// The reader on its own: one screenshot, no room, and what was copied off it, for its sender only.
// The picture goes once it has been read, and everything else an hour after it began.
import { vOnCompleteArgs } from "@convex-dev/workpool";
import { v } from "convex/values";
import type { RawReading } from "../shared/types";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalAction, internalMutation, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { addressHash } from "./address";
import { holdCost } from "./budget";
import { DEMO_LIFE_MS, spend, TOO_MANY_DEMOS } from "./limits";
import { problemWith, readers, TWICE } from "./picture";
import { hashKey } from "./players";
import { readPicture, type Outcome } from "./reading";
import { clip } from "./show";
import { rawReading } from "./validators";

const own = { demoId: v.id("demos"), playerKey: v.string() };
const job = { demoId: v.id("demos") }; // all that anything scheduled is told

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
    await ctx.scheduler.runAfter(DEMO_LIFE_MS, internal.demo.forget, { demoId });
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
    await readers.enqueueAction(ctx, internal.demo.read, { demoId },
      { retry: TWICE, onComplete: internal.demo.onRead, context: { demoId } });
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

export const claim = internalMutation({
  args: job,
  handler: async (ctx, { demoId }) => {
    const row = await ctx.db.get("demos", demoId);
    if (row?.status !== "reading" || !row.storageId) return { kind: "stop" as const };
    const day = await holdCost(ctx, row.address);
    return day ? { kind: "go" as const, day, storageId: row.storageId } : { kind: "over" as const };
  },
});

export const read = internalAction({
  args: job,
  handler: async (ctx, { demoId }): Promise<Outcome> => {
    const claim = await ctx.runMutation(internal.demo.claim, { demoId });
    if (claim.kind !== "go") return { kind: claim.kind };
    return readPicture(ctx, claim, raw => ctx.runMutation(internal.demo.save, { demoId, raw }));
  },
});

async function dropPicture(ctx: MutationCtx, { storageId }: Doc<"demos">) {
  if (storageId && await ctx.db.system.get("_storage", storageId)) await ctx.storage.delete(storageId);
}

/** The reading is over, so the picture and the address go. Only the first call for a picture counts. */
async function end(ctx: MutationCtx, demoId: Id<"demos">, status: "read" | "not_price" | "down", raw?: RawReading) {
  const row = await ctx.db.get("demos", demoId);
  if (row?.status !== "reading") return;
  await dropPicture(ctx, row);
  await ctx.db.patch("demos", demoId, { status, raw, storageId: undefined, address: undefined });
}

export const save = internalMutation({
  args: { ...job, raw: rawReading },
  handler: (ctx, { demoId, raw }) => end(ctx, demoId, "read", clip(raw)),
});

/** Runs once for every job, however it ended. After a reading was saved it changes nothing. */
export const onRead = internalMutation({
  args: vOnCompleteArgs(v.object(job)),
  handler: async (ctx, { context: { demoId }, result }) => {
    const notPrice = result.kind === "success" && (result.returnValue as Outcome).kind === "not_price";
    await end(ctx, demoId, notPrice ? "not_price" : "down");
  },
});

export const forget = internalMutation({
  args: job,
  handler: async (ctx, { demoId }) => {
    const row = await ctx.db.get("demos", demoId);
    if (!row) return;
    await dropPicture(ctx, row);
    await ctx.db.delete("demos", demoId);
  },
});
