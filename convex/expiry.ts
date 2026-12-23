// Rooms go 24 hours after they were opened, and rate-limit counts after 25.
import { v } from "convex/values";
import { components, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { internalMutation, type MutationCtx } from "./_generated/server";
import { closeEntryHolds } from "./budget";
import { deletePicture } from "./files";
import { LIMIT_LIFE_MS } from "./limits";
import { presence } from "./players";

const ROOMS = 50;
const BUDGET = 500; // rows deleted in one run, to stay well inside a mutation's limits
const PRESENT = 200; // someone's presence rows: a session and its token for each open tab

// What's left of the budget. The room itself goes last, so a run that stops half way is picked up again.
async function removeRoom(ctx: MutationCtx, roomId: Id<"rooms">, left: number): Promise<number> {
  const rounds = await ctx.db.query("rounds").withIndex("by_room", q => q.eq("roomId", roomId)).collect();
  for (const round of rounds) {
    if (left <= 0) return 0;
    const entries = await ctx.db.query("entries")
      .withIndex("by_round_player", q => q.eq("roundId", round._id)).take(left);
    for (const entry of entries) {
      await deletePicture(ctx, entry.storageId);
      await closeEntryHolds(ctx, entry._id); // only there if its round was never wiped
      await ctx.db.delete("entries", entry._id);
    }
    left -= entries.length;
    if (left <= 0) return 0;
    await ctx.db.delete("rounds", round._id);
    left--;
  }
  const players = await ctx.db.query("players").withIndex("by_room", q => q.eq("roomId", roomId)).collect();
  const seen = new Set((await presence.listRoom(ctx, roomId)).map(s => s.userId));
  for (const player of players) {
    if (left <= 0) return 0;
    // One person at a time: presence.removeRoom would take everyone's tabs in one go.
    if (seen.has(player._id)) {
      await presence.removeRoomUser(ctx, roomId, player._id);
      left -= PRESENT;
    }
    await ctx.db.delete("players", player._id);
    left--;
  }
  if (left <= 0) return 0;
  await presence.removeRoom(ctx, roomId); // by now only the room's token
  await ctx.db.delete("rooms", roomId);
  return left - 1;
}

export const room = internalMutation({
  args: { roomId: v.id("rooms"), left: v.number() },
  handler: (ctx, { roomId, left }) => removeRoom(ctx, roomId, left),
});

// Each room is deleted in a transaction of its own, so one that fails is left whole and the rest go.
export const rooms = internalMutation({
  // A cursor is only good for the very query that made it, so the first run's `before` goes with it.
  args: { cursor: v.optional(v.string()), before: v.optional(v.number()) },
  handler: async (ctx, { cursor, before = Date.now() }) => {
    const { page, isDone, continueCursor } = await ctx.db.query("rooms")
      .withIndex("by_expiry", q => q.lte("expiresAt", before))
      .paginate({ cursor: cursor ?? null, numItems: ROOMS });
    let left = BUDGET;
    for (const { _id: roomId } of page) {
      try {
        left = await ctx.runMutation(internal.expiry.room, { roomId, left });
      } catch {
        console.error("Couldn't delete a room", roomId); // nothing else: an error's text can quote a screen
      }
      if (left <= 0) break;
    }
    // Out of budget: the same page again, without what has gone. Otherwise on to the next one.
    if (left <= 0) await ctx.scheduler.runAfter(0, internal.expiry.rooms, { cursor, before });
    else if (!isDone) await ctx.scheduler.runAfter(0, internal.expiry.rooms, { cursor: continueCursor, before });
  },
});

// They're keyed by hashes of device keys and network addresses, and never go by themselves. The
// component takes the old ones 100 at a time.
export const limits = internalMutation({
  args: {},
  handler: async ctx => {
    await ctx.runMutation(components.rateLimiter.lib.clearAll, { before: Date.now() - LIMIT_LIFE_MS });
  },
});
