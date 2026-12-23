// What happens to a screenshot sent without a room, once it's here: read, cleared away, forgotten.
import { vOnCompleteArgs } from "@convex-dev/workpool";
import { v } from "convex/values";
import type { RawReading } from "../shared/types";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalAction, internalMutation, type MutationCtx } from "./_generated/server";
import { closeHolds, holdCost } from "./budget";
import { deletePicture } from "./files";
import { DEMO_LIFE_MS } from "./limits";
import { isOneOff, readPicture, type Outcome } from "./readPicture";
import { clip } from "./show";
import { rawReading } from "./validators";

const ROWS = 100;
const job = { demoId: v.id("demos") }; // all that anything scheduled is told

export const claim = internalMutation({
  args: { ...job, run: v.string() },
  handler: async (ctx, { demoId, run }) => {
    const row = await ctx.db.get("demos", demoId);
    if (row?.status !== "reading" || !row.storageId) return { kind: "stop" as const };
    const held = await holdCost(ctx, demoId, run, row.address);
    return held ? { kind: "go" as const, storageId: row.storageId } : { kind: "over" as const };
  },
});

export const read = internalAction({
  args: job,
  handler: (ctx, { demoId }): Promise<Outcome> => readPicture(ctx, demoId, {
    claim: run => ctx.runMutation(internal.demoReading.claim, { demoId, run }),
    save: raw => ctx.runMutation(internal.demoReading.save, { demoId, raw }),
  }),
});

type Ended = Exclude<Doc<"demos">["status"], "sending" | "reading">;

/** The reading is over, so the picture and the address go. Only the first call for a picture counts. */
async function end(ctx: MutationCtx, demoId: Id<"demos">, status: Ended, raw?: RawReading) {
  const row = await ctx.db.get("demos", demoId);
  if (row?.status !== "reading") return;
  await deletePicture(ctx, row.storageId);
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
    const kind = result.kind === "success" ? (result.returnValue as Outcome).kind : null;
    const oneOff = result.kind === "failed" && isOneOff(result.error); // about this picture only
    await end(ctx, demoId, kind === "not_price" ? kind : oneOff || kind === "refused" ? "unread" : "down");
    await closeHolds(ctx, demoId);
  },
});

export const forget = internalMutation({
  args: job,
  handler: async (ctx, { demoId }) => {
    const row = await ctx.db.get("demos", demoId);
    if (!row) return;
    await deletePicture(ctx, row.storageId);
    await closeHolds(ctx, demoId); // a lost job's, which hold the address
    await ctx.db.delete("demos", demoId);
  },
});

// For any whose own run was missed. Each goes in a transaction of its own, and `after` carries the
// sweep past one that fails. Only ids are logged: an error's text can quote a screen.
export const sweep = internalMutation({
  args: { after: v.optional(v.number()) },
  handler: async (ctx, { after = 0 }) => {
    const old = await ctx.db.query("demos").withIndex("by_creation_time", q =>
      q.gt("_creationTime", after).lte("_creationTime", Date.now() - DEMO_LIFE_MS)).take(ROWS);
    for (const { _id: demoId } of old) {
      await ctx.runMutation(internal.demoReading.forget, { demoId })
        .catch(() => console.error("Couldn't delete a demo", demoId));
    }
    if (old.length === ROWS) {
      await ctx.scheduler.runAfter(0, internal.demoReading.sweep, { after: old[ROWS - 1]!._creationTime });
    }
  },
});
