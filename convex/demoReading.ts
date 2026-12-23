// What happens to a screenshot sent without a room, once it's here: read, cleared away, forgotten.
import { vOnCompleteArgs } from "@convex-dev/workpool";
import { v } from "convex/values";
import type { RawReading } from "../shared/types";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalAction, internalMutation, type MutationCtx } from "./_generated/server";
import { holdCost } from "./budget";
import { readPicture, type Outcome } from "./reading";
import { clip } from "./show";
import { rawReading } from "./validators";

const job = { demoId: v.id("demos") }; // all that anything scheduled is told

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
    const claim = await ctx.runMutation(internal.demoReading.claim, { demoId });
    if (claim.kind !== "go") return { kind: claim.kind };
    return readPicture(ctx, claim, raw => ctx.runMutation(internal.demoReading.save, { demoId, raw }));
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
