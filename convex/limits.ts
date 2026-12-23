// Limits and allowances, in one place.
import { DAY, HOUR, MINUTE, RateLimiter } from "@convex-dev/rate-limiter";
import { addressHash } from "./address";
import { components } from "./_generated/api";
import type { MutationCtx } from "./_generated/server";

export * from "../shared/times";

export const READ_TIMEOUT_MS = 20_000; // one try at one screenshot
export const UNKNOWN_COST_USD = 0.02; // counted when the gateway reports no cost

export const MAX_PLAYERS = 12; // the host included
export const ROOM_LIFE_MS = DAY;
export const PICTURE_LIFE_MS = HOUR; // after its round ended
export const UNCLAIMED_MS = 50 * MINUTE; // an upload nobody claimed: with the sweep, gone within the hour
export const LIMIT_LIFE_MS = 25 * HOUR; // rate-limit counts: the longest window is a day
export const JOIN_WINDOW_MS = 2 * HOUR; // after this, no new people

export const CAPTURE_MS = 90_000; // from GO, to pick a picture or type
export const UPLOAD_GRACE_MS = 20_000; // after capture closes, for a picture still on its way
export const CONFIRM_MS = 45_000; // after a reading, though never ending before capture closes
export const HARD_STOP_MS = 80_000; // after capture closes, everything still open is put out
export const REVEAL_DELAY_MS = 1_500; // so every screen flips together
export const MAX_ROUNDS = 50;
export const MAX_TEXT = 80; // anything typed about a price

export const DEMO_LIFE_MS = HOUR; // a screenshot sent without a room, and what was read from it
export const MAX_PICTURE_BYTES = 2 * 1024 * 1024;
export const DAILY_SPEND_MICROS = 5_000_000; // $5 of AI a day, in millionths of a dollar
export const RESERVED_MICROS = 20_000; // held for a try until its real cost is known

export const SLOW_DOWN = { problem: "Slow down. Try again in a moment." };
export const TOO_MANY = { problem: "Too many tries. Wait a minute and try again." };
export const TOO_MANY_ROOMS = { problem: "Too many rooms opened. Try again in a few minutes." };
export const TOO_MANY_DEMOS = { problem: "Too many screenshots for now. Try again in a few minutes." };

// A token bucket starts full and refills steadily: `rate` at once, then `rate` more per period. Spread
// out, nearly twice `rate` gets through in one period (19 in the first minute of "10 a minute").
//
// A device key is made up by the caller, so opening rooms and wrong codes are also counted by network
// address. Friends on one Wi-Fi, and phones on one mobile network, share an address, so that limit is
// generous. The app-wide ones are a backstop no single address can use up: 300 rooms an hour is under
// 10,000 a day, so codes can't run out. Their shards cut write conflicts only between calls from
// different addresses: each address has one bucket, so its own calls can still conflict. Each shard holds 20: more shards mean fewer conflicts but refusals that start further below
// the total, so those two totals are approximate (refusals can start about a tenth early).
export const rateLimiter = new RateLimiter(components.rateLimiter, {
  createRoom: { kind: "token bucket", rate: 10, period: HOUR }, // per device
  createRoomAddress: { kind: "token bucket", rate: 60, period: HOUR },
  createRoomAnyone: { kind: "token bucket", rate: 300, period: HOUR, shards: 15 },
  wrongCode: { kind: "token bucket", rate: 10, period: MINUTE }, // per device
  wrongCodeAddress: { kind: "token bucket", rate: 30, period: MINUTE },
  wrongCodeAnyone: { kind: "token bucket", rate: 600, period: MINUTE, shards: 30 },
  join: { kind: "token bucket", rate: 10, period: MINUTE }, // per device
  heartbeat: { kind: "token bucket", rate: 120, period: MINUTE }, // per player
  screenshot: { kind: "token bucket", rate: 6, period: MINUTE }, // per player
  demo: { kind: "token bucket", rate: 5, period: HOUR }, // per device, for a screenshot without a room
  demoAddress: { kind: "token bucket", rate: 30, period: HOUR },
  demoAnyone: { kind: "token bucket", rate: 300, period: HOUR, shards: 15 },
  aiAddress: { kind: "token bucket", rate: 300, period: DAY, capacity: 120 }, // AI readings
});

type Counted = "createRoom" | "wrongCode" | "demo";

// The caller's own buckets (device, and address if there is one), or null if either is used up.
async function ownBuckets(ctx: MutationCtx, what: Counted, keyHash: string) {
  const address = await addressHash(ctx);
  const own = [{ name: what, key: keyHash }, ...(address ? [{ name: `${what}Address` as const, key: address }] : [])];
  for (const { name, key } of own) if (!(await rateLimiter.check(ctx, name, { key })).ok) return null;
  return own;
}

export async function isBlocked(ctx: MutationCtx, what: Counted, keyHash: string): Promise<boolean> {
  return !(await ownBuckets(ctx, what, keyHash)) || !(await rateLimiter.check(ctx, `${what}Anyone`)).ok;
}

// Counts one try. A refused one is counted nowhere, so a blocked caller can't use up anyone else's share.
export async function spend(ctx: MutationCtx, what: Counted, keyHash: string): Promise<boolean> {
  const own = await ownBuckets(ctx, what, keyHash);
  if (!own || !(await rateLimiter.limit(ctx, `${what}Anyone`)).ok) return false;
  for (const { name, key } of own) await rateLimiter.limit(ctx, name, { key });
  return true;
}
