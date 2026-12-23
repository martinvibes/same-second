// The reader on its own: one screenshot, no room, and what was copied off it, for its sender only.
// The picture goes once it has been read, and everything else an hour after it began (demoReading.ts).
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { mutation, query, type QueryCtx } from "./_generated/server";
import { addressHash } from "./address";
import { DEMO_LIFE_MS, spend, TOO_MANY_DEMOS } from "./limits";
import { problemWith, readers, TWICE } from "./picture";
import { hashKey } from "./players";

const own = { demoId: v.id("demos"), playerKey: v.string() };

async function ownDemo(ctx: QueryCtx, demoId: Id<"demos">, playerKey: string) {
  const keyHash = await hashKey(playerKey);
  const row = await ctx.db.get("demos", demoId);
  return row?.keyHash === keyHash ? row : null;
}

export const begin = mutation({
  args: { playerKey: v.string() },
  handler: async (ctx, { playerKey }) => {
    const keyHash = await hashKey(playerKey);
    if (!(await spend(ctx, "demo", keyHash))) return TOO_MANY_DEMOS;
    const demoId = await ctx.db.insert("demos", { keyHash, status: "sending" });
    await ctx.scheduler.runAfter(DEMO_LIFE_MS, internal.demoReading.forget, { demoId });
    return { demoId, uploadUrl: await ctx.storage.generateUploadUrl() };
  },
});

async function isSomeones(ctx: QueryCtx, storageId: Id<"_storage">) {
  const inRound = await ctx.db.query("entries").withIndex("by_storage", q => q.eq("storageId", storageId)).first();
  return inRound ?? await ctx.db.query("demos").withIndex("by_storage", q => q.eq("storageId", storageId)).first();
}

export const finish = mutation({
  args: { ...own, storageId: v.id("_storage") },
  handler: async (ctx, { demoId, playerKey, storageId }) => {
    const row = await ownDemo(ctx, demoId, playerKey);
    const file = await ctx.db.system.get("_storage", storageId);
    if (!file) return { problem: "That picture didn't arrive. Try again." };
    // Checked first, so naming someone else's picture neither shows it nor deletes it.
    if (await isSomeones(ctx, storageId)) return { problem: "That picture was already sent." };
    const problem = row?.status === "sending" ? problemWith(file) : "That took too long. Send it again.";
    if (problem) {
      await ctx.storage.delete(storageId);
      if (row?.status === "sending") await ctx.db.delete("demos", demoId);
      return { problem };
    }
    // On the row and not in the job, whose arguments Convex keeps for 7 days.
    const address = await addressHash(ctx) ?? undefined;
    await ctx.db.patch("demos", demoId, { status: "reading", storageId, address });
    await readers.enqueueAction(ctx, internal.demoReading.read, { demoId },
      { retry: TWICE, onComplete: internal.demoReading.onRead, context: { demoId } });
    return { ok: true as const };
  },
});

export const mine = query({
  args: own,
  handler: async (ctx, { demoId, playerKey }) => {
    const row = await ownDemo(ctx, demoId, playerKey);
    return row && { status: row.status, raw: row.raw ?? null };
  },
});
