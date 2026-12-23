// Limits and allowances, in one place.
import { DAY, HOUR, MINUTE, RateLimiter } from "@convex-dev/rate-limiter";
import { components } from "./_generated/api";
import type { MutationCtx } from "./_generated/server";

export const READ_TIMEOUT_MS = 20_000; // one screenshot, including the retry
export const UNKNOWN_COST_USD = 0.02; // counted when the gateway reports no cost

export const MAX_PLAYERS = 12; // the host included
export const ROOM_LIFE_MS = DAY;
export const JOIN_WINDOW_MS = 2 * HOUR; // after this, no new people
export const HEARTBEAT_MS = 10_000;
export const HOST_AWAY_MS = 30_000; // then someone else may take over

export const TOO_MANY = { problem: "Too many tries. Wait a minute and try again." };

// Token buckets, so a full allowance can't be had twice across a window's edge.
export const rateLimiter = new RateLimiter(components.rateLimiter, {
  createRoom: { kind: "token bucket", rate: 10, period: HOUR }, // per device
  join: { kind: "token bucket", rate: 10, period: MINUTE }, // per device
  wrongCode: { kind: "token bucket", rate: 10, period: MINUTE }, // per device
  wrongCodeAnyone: { kind: "token bucket", rate: 60, period: MINUTE }, // the whole app
});

export async function wrongCodesBlocked(ctx: MutationCtx, keyHash: string): Promise<boolean> {
  const own = await rateLimiter.check(ctx, "wrongCode", { key: keyHash });
  const all = await rateLimiter.check(ctx, "wrongCodeAnyone");
  return !own.ok || !all.ok;
}

export async function countWrongCode(ctx: MutationCtx, keyHash: string): Promise<void> {
  await rateLimiter.limit(ctx, "wrongCode", { key: keyHash });
  await rateLimiter.limit(ctx, "wrongCodeAnyone");
}
