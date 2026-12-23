// Screenshots, and what was read from them, go an hour after their round. settle() asks for that to
// the second; the sweeps here catch a run that was missed, and uploads nobody claimed.
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, type MutationCtx } from "./_generated/server";
import { CAPTURE_MS, HARD_STOP_MS, PICTURE_LIFE_MS, UNCLAIMED_MS } from "./limits";
import { settle } from "./settle";

const ROUNDS = 40; // of at most 12 entries each
const FILES = 100;

// Deleting a file that's already gone throws.
export async function deletePicture(ctx: MutationCtx, id: Id<"_storage"> | undefined): Promise<void> {
  if (id && await ctx.db.system.get("_storage", id)) await ctx.storage.delete(id);
}

async function wipeRound(ctx: MutationCtx, roundId: Id<"rounds">) {
  const rows = await ctx.db.query("entries").withIndex("by_round_player", q => q.eq("roundId", roundId)).collect();
  for (const row of rows) {
    await deletePicture(ctx, row.storageId);
    await ctx.db.patch("entries", row._id,
      { storageId: undefined, raw: undefined, readAt: undefined, address: undefined });
  }
  await ctx.db.patch("rounds", roundId, { wiped: true });
}

/** Asked for by settle(), for an hour after the reveal. */
export const wipe = internalMutation({
  args: { roundId: v.id("rounds") },
  handler: async (ctx, { roundId }) => {
    const round: Doc<"rounds"> | null = await ctx.db.get("rounds", roundId);
    if (round?.state === "revealed") await wipeRound(ctx, roundId);
  },
});

export const pictures = internalMutation({
  args: {},
  handler: async ctx => {
    const now = Date.now();
    // A round can be revealed before capture closes, so this looks a little further than the hour.
    const due = await ctx.db.query("rounds").withIndex("by_wiped", q =>
      q.eq("wiped", undefined).lte("captureEndsAt", now - PICTURE_LIFE_MS + CAPTURE_MS)).take(ROUNDS);
    let wiped = 0;
    for (const round of due) {
      // Never revealed, because a scheduled run failed: it ended at the hard stop.
      const ended = round.revealAt ?? round.captureEndsAt + HARD_STOP_MS;
      if (ended + PICTURE_LIFE_MS > now) continue;
      if (round.state === "running") await settle(ctx, round._id, now);
      await wipeRound(ctx, round._id);
      wiped++;
    }
    if (due.length === ROUNDS && wiped) await ctx.scheduler.runAfter(0, internal.cleanup.pictures, {});
  },
});

// Only the app's own storage is seen here: the website's files are in the hosting component's.
export const uploads = internalMutation({
  args: { after: v.optional(v.number()) },
  handler: async (ctx, { after = 0 }) => {
    const files = await ctx.db.system.query("_storage").withIndex("by_creation_time", q =>
      q.gt("_creationTime", after).lt("_creationTime", Date.now() - UNCLAIMED_MS)).take(FILES);
    for (const { _id } of files) {
      const used = await ctx.db.query("entries").withIndex("by_storage", q => q.eq("storageId", _id)).first();
      if (!used) await ctx.storage.delete(_id);
    }
    if (files.length === FILES) {
      await ctx.scheduler.runAfter(0, internal.cleanup.uploads, { after: files[FILES - 1]!._creationTime });
    }
  },
});
