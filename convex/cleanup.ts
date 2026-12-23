// Screenshots, and what was read from them, go an hour after their round. settle() asks for that to
// the second; the sweeps here catch a run that was missed, and any file that no row has.
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { internalMutation, type MutationCtx } from "./_generated/server";
import { closeEntryHolds } from "./budget";
import { CAPTURE_MS, HARD_STOP_MS, PICTURE_LIFE_MS, UNCLAIMED_MS } from "./limits";
import { deletePicture, isTaken } from "./files";

const ROUNDS = 40; // of at most 12 entries each
const FILES = 100;

async function wipeRound(ctx: MutationCtx, roundId: Id<"rounds">) {
  const rows = await ctx.db.query("entries").withIndex("by_round_player", q => q.eq("roundId", roundId)).collect();
  for (const row of rows) {
    await deletePicture(ctx, row.storageId);
    await closeEntryHolds(ctx, row._id);
    await ctx.db.patch("entries", row._id,
      { storageId: undefined, raw: undefined, readAt: undefined, address: undefined });
  }
  await ctx.db.patch("rounds", roundId, { wiped: true });
}

/** Asked for by settle(), for an hour after the reveal. */
export const wipe = internalMutation({
  args: { roundId: v.id("rounds") },
  handler: async (ctx, { roundId }) => {
    if ((await ctx.db.get("rounds", roundId))?.state === "revealed") await wipeRound(ctx, roundId);
  },
});

/** For the sweep, which has checked the hour itself: the pictures go whatever state the round is in. */
export const wipeOverdue = internalMutation({
  args: { roundId: v.id("rounds") },
  handler: (ctx, { roundId }) => wipeRound(ctx, roundId),
});

// Each round is handled in a transaction of its own, so one that fails is rolled back alone. The
// cursor carries the sweep past it. Only ids are logged: an error's text can quote a screen.
// A cursor is only good for the very query that made it, so the first run's `before` goes with it.
export const pictures = internalMutation({
  args: { cursor: v.optional(v.string()), before: v.optional(v.number()) },
  handler: async (ctx, { cursor, before = Date.now() }) => {
    const now = Date.now();
    // A round can be revealed before capture closes, so this looks a little further than the hour.
    const { page, isDone, continueCursor } = await ctx.db.query("rounds").withIndex("by_wiped", q =>
      q.eq("wiped", undefined).lte("captureEndsAt", before - PICTURE_LIFE_MS + CAPTURE_MS))
      .paginate({ cursor: cursor ?? null, numItems: ROUNDS });
    for (const round of page) {
      // Never revealed, because a scheduled run failed: it ended at the hard stop.
      const ended = round.revealAt ?? round.captureEndsAt + HARD_STOP_MS;
      if (ended + PICTURE_LIFE_MS > now) continue;
      const roundId = round._id;
      if (round.state === "running") {
        await ctx.runMutation(internal.settle.run, { roundId, at: now })
          .catch(() => console.error("Couldn't settle a round", roundId));
      }
      await ctx.runMutation(internal.cleanup.wipeOverdue, { roundId })
        .catch(() => console.error("Couldn't wipe a round", roundId));
    }
    if (!isDone) await ctx.scheduler.runAfter(0, internal.cleanup.pictures, { cursor: continueCursor, before });
  },
});

// A picture is stored together with its row (picture.ts), so all there is to find is what the reader's own test
// (readerCheck.ts) left behind. Only the app's storage is seen here: the website's files are in the hosting component's.
export const uploads = internalMutation({
  args: { after: v.optional(v.number()) },
  handler: async (ctx, { after = 0 }) => {
    const files = await ctx.db.system.query("_storage").withIndex("by_creation_time", q =>
      q.gt("_creationTime", after).lt("_creationTime", Date.now() - UNCLAIMED_MS)).take(FILES);
    for (const { _id } of files) {
      if (!(await isTaken(ctx, _id))) await ctx.storage.delete(_id);
    }
    if (files.length === FILES) {
      await ctx.scheduler.runAfter(0, internal.cleanup.uploads, { after: files[FILES - 1]!._creationTime });
    }
  },
});
