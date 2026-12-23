// What the AI costs, and when a picture isn't sent to it. Each try first holds $0.02 of the day's
// $5. When it's over, the real cost takes that place, and comes out of its address's $1 too. A try
// that dies keeps the $0.02 counted.
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, type MutationCtx } from "./_generated/server";
import { DAILY_SPEND_MICROS, HARD_STOP_MS, rateLimiter, RESERVED_MICROS, UNKNOWN_COST_USD } from "./limits";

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

// All a job is told.
export const jobArgs = { entryId: v.id("entries"), attempt: v.number() };
// `run` is made up by the job for each try, so that asking twice changes nothing.
const tryArgs = { ...jobArgs, run: v.string() };

const holdsFor = (ctx: MutationCtx, entryId: Id<"entries">, attempt: number) =>
  ctx.db.query("holds").withIndex("by_entry", q => q.eq("entryId", entryId).eq("attempt", attempt)).collect();

/** Asked at the start of every try: is the picture still wanted, and can it be paid for? */
export const claim = internalMutation({
  args: tryArgs,
  handler: async (ctx, { entryId, attempt, run }) => {
    const stop = { kind: "stop" as const };
    const over = { kind: "over" as const };
    const row = await ctx.db.get("entries", entryId);
    if (!row?.storageId || row.attempt !== attempt || row.status !== "reading") return stop;
    const round = (await ctx.db.get("rounds", row.roundId))!;
    if (round.state === "revealed" || Date.now() >= round.captureEndsAt + HARD_STOP_MS) return stop;
    const go = { kind: "go" as const, storageId: row.storageId };
    const held = (await holdsFor(ctx, entryId, attempt)).find(hold => hold.run === run);
    if (held) return go;
    const { address } = row;
    if (address && !(await rateLimiter.check(ctx, "aiSpendAddress", { key: address, count: RESERVED_MICROS })).ok) return over;
    const day = await reserveSpend(ctx);
    if (!day) return over;
    await ctx.db.insert("holds", { entryId, attempt, run, day, address });
    return go;
  },
});

// Puts the cost in the held money's place, once: then the hold is gone.
async function close(ctx: MutationCtx, { _id, day, address }: Doc<"holds">, costUsd: number) {
  const cost = Math.round(costUsd * 1e6);
  const total = (await spendOn(ctx, day))!;
  await ctx.db.patch("spend", total._id, { micros: total.micros - RESERVED_MICROS + cost });
  // `reserve` takes it even if the address can't afford it: the money is already spent.
  if (address) await rateLimiter.limit(ctx, "aiSpendAddress", { key: address, count: cost, reserve: true });
  await ctx.db.delete("holds", _id);
}

export const settleCost = internalMutation({
  args: { ...tryArgs, costUsd: v.number() },
  handler: async (ctx, { entryId, attempt, run, costUsd }) => {
    const hold = (await holdsFor(ctx, entryId, attempt)).find(held => held.run === run);
    if (hold) await close(ctx, hold, costUsd);
  },
});

/** The job has ended. A try that died before settling is charged what was held for it. */
export async function closeHolds(ctx: MutationCtx, entryId: Id<"entries">, attempt: number): Promise<void> {
  for (const hold of await holdsFor(ctx, entryId, attempt)) await close(ctx, hold, UNKNOWN_COST_USD);
}
