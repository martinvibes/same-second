// Who may do how much, how often.
import { DAY, HOUR, MINUTE, RateLimiter } from "@convex-dev/rate-limiter";
import { addressHash } from "./address";
import { components } from "./_generated/api";
import type { MutationCtx } from "./_generated/server";

const ADDRESS_MICROS = 1_000_000; // $1 of AI for any one address, refilling over a day

// A token bucket starts full and refills steadily: `rate` at once, then `rate` more per period. Spread
// out, nearly twice `rate` gets through in one period (19 in the first minute of "10 a minute").
//
// A device key is made up by the caller, so what matters is also counted by network address. People on
// one Wi-Fi or mobile network share an address, so that limit is generous.
//
// The app-wide ones bound what everyone together can do: 300 rooms an hour is under 10,000 a day, so
// codes can't run out. One address can use up a fifth of the rooms and a twentieth of the wrong codes.
// Someone with many addresses can use up all of them, and then nobody else opens a room, or mistypes a
// code, until they refill. Their shards cut write conflicts only between addresses, as each address has
// one bucket. Each shard holds 20, and refusals can start about a tenth below the total.
export const rateLimiter = new RateLimiter(components.rateLimiter, {
  createRoom: { kind: "token bucket", rate: 10, period: HOUR }, // per device
  createRoomAddress: { kind: "token bucket", rate: 60, period: HOUR },
  createRoomAnyone: { kind: "token bucket", rate: 300, period: HOUR, shards: 15 },
  wrongCode: { kind: "token bucket", rate: 10, period: MINUTE }, // per device
  wrongCodeAddress: { kind: "token bucket", rate: 30, period: MINUTE },
  wrongCodeAnyone: { kind: "token bucket", rate: 600, period: MINUTE, shards: 30 },
  join: { kind: "token bucket", rate: 10, period: MINUTE }, // per device
  joinAddress: { kind: "token bucket", rate: 30, period: MINUTE },
  heartbeat: { kind: "token bucket", rate: 120, period: MINUTE }, // per player
  screenshot: { kind: "token bucket", rate: 6, period: MINUTE }, // per player
  // Pictures stored for rounds. Counted a moment later, or friends sending at once would clash.
  pictureAddress: { kind: "token bucket", rate: 120, period: HOUR, applyUpdates: "asynchronously" },
  demo: { kind: "token bucket", rate: 5, period: HOUR }, // per device, for a screenshot without a room
  demoAddress: { kind: "token bucket", rate: 30, period: HOUR },
  demoAnyone: { kind: "token bucket", rate: 300, period: HOUR, shards: 15 },
  publicAddress: { kind: "fixed window", rate: 10, period: DAY, start: 0 }, // rounds in one UTC day
  publicAnyone: { kind: "fixed window", rate: 100, period: DAY, start: 0 },
  aiSpendAddress: { kind: "token bucket", rate: ADDRESS_MICROS, period: DAY }, // what its AI readings cost, in millionths
});

type Counted = "createRoom" | "wrongCode" | "demo";
type Keyed = Counted | "join" | "public";
type Bucket = { name: Exclude<Keyed, "public"> | `${Keyed}Address` | "publicAnyone"; key: string };

async function haveRoom(ctx: MutationCtx, buckets: Bucket[]) {
  for (const { name, key } of buckets) if (!(await rateLimiter.check(ctx, name, { key })).ok) return false;
  return true;
}
async function countIn(ctx: MutationCtx, buckets: Bucket[]) {
  for (const { name, key } of buckets) await rateLimiter.limit(ctx, name, { key });
}

// The caller's own buckets (device, and address if there is one), or null if either is used up.
async function ownBuckets(ctx: MutationCtx, what: Counted | "join", keyHash: string) {
  const address = await addressHash(ctx);
  const own: Bucket[] = [{ name: what, key: keyHash }];
  if (address) own.push({ name: `${what}Address`, key: address });
  return await haveRoom(ctx, own) ? own : null;
}

export async function isBlocked(ctx: MutationCtx, what: Counted, keyHash: string): Promise<boolean> {
  return !(await ownBuckets(ctx, what, keyHash)) || !(await rateLimiter.check(ctx, `${what}Anyone`)).ok;
}

// Counts one try. A refused one is counted nowhere, so a blocked caller can't use up anyone else's share.
export async function spend(ctx: MutationCtx, what: Counted | "join", keyHash: string): Promise<boolean> {
  const own = await ownBuckets(ctx, what, keyHash);
  if (!own || (what !== "join" && !(await rateLimiter.limit(ctx, `${what}Anyone`)).ok)) return false;
  await countIn(ctx, own);
  return true;
}

// Counts one round going public, if today still takes one. Every day has counters of its own: the sweep
// deletes a counter by its age, and one used day after day would start again from nothing at noon.
export async function spendPublic(ctx: MutationCtx): Promise<boolean> {
  const day = new Date().toISOString().slice(0, 10);
  const address = await addressHash(ctx);
  const today: Bucket[] = [{ name: "publicAnyone", key: day }];
  if (address) today.push({ name: "publicAddress", key: `${day} ${address}` });
  if (!(await haveRoom(ctx, today))) return false;
  await countIn(ctx, today);
  return true;
}
