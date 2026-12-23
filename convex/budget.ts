// What the AI costs, and when a picture isn't sent to it. Each try first holds $0.02 of the day's
// $5 and then puts its real cost in that place. A try that dies keeps the $0.02 counted.
import { v } from "convex/values";
import { internalMutation, type MutationCtx } from "./_generated/server";
import { DAILY_SPEND_MICROS, HARD_STOP_MS, rateLimiter, RESERVED_MICROS } from "./limits";

const spendOn = (ctx: MutationCtx, day: string) =>
  ctx.db.query("spend").withIndex("by_day", q => q.eq("day", day)).unique();

/** The UTC day the money was held on, or null if that would go over the limit. */
export async function reserveSpend(ctx: MutationCtx): Promise<string | null> {
  const day = new Date().toISOString().slice(0, 10);
  const row = await spendOn(ctx, day);
  const micros = (row?.micros ?? 0) + RESERVED_MICROS;
  if (micros > DAILY_SPEND_MICROS) return null;
  if (row) await ctx.db.patch("spend", row._id, { micros });
  else await ctx.db.insert("spend", { day, micros });
  return day;
}

export async function settleSpend(ctx: MutationCtx, day: string, costUsd: number): Promise<void> {
  const row = (await spendOn(ctx, day))!;
  await ctx.db.patch("spend", row._id, { micros: row.micros - RESERVED_MICROS + Math.round(costUsd * 1e6) });
}

export const settleCost = internalMutation({
  args: { day: v.string(), costUsd: v.number() },
  handler: (ctx, { day, costUsd }) => settleSpend(ctx, day, costUsd),
});

/** One try's money, counted for its address too. The day it's held on, or null if either is used up. */
export async function holdCost(ctx: MutationCtx, address?: string): Promise<string | null> {
  const limit = address ? { key: address } : null;
  if (limit && !(await rateLimiter.check(ctx, "aiAddress", limit)).ok) return null;
  const day = await reserveSpend(ctx);
  if (day && limit) await rateLimiter.limit(ctx, "aiAddress", limit);
  return day;
}

// All a job is told.
export const jobArgs = { entryId: v.id("entries"), attempt: v.number() };

/** Asked at the start of every try: is the picture still wanted, and can it be paid for? */
export const claim = internalMutation({
  args: jobArgs,
  handler: async (ctx, { entryId, attempt }) => {
    const stop = { kind: "stop" as const };
    const row = await ctx.db.get("entries", entryId);
    if (!row?.storageId || row.attempt !== attempt || row.status !== "reading") return stop;
    const round = (await ctx.db.get("rounds", row.roundId))!;
    if (round.state === "revealed" || Date.now() >= round.captureEndsAt + HARD_STOP_MS) return stop;
    const day = await holdCost(ctx, row.address);
    return day ? { kind: "go" as const, day, storageId: row.storageId } : { kind: "over" as const };
  },
});
