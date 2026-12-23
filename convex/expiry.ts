// Rooms go 24 hours after they were opened, and rate-limit counts after 25.
import { components, internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { internalMutation, type MutationCtx } from "./_generated/server";
import { deletePicture } from "./cleanup";
import { LIMIT_LIFE_MS } from "./limits";
import { presence } from "./players";

const ROOMS = 50;
const BUDGET = 500; // rows deleted in one run, to stay well inside a mutation's limits
const PRESENT = 200; // someone's presence rows: a session and its token for each open tab

// What's left of the budget. The room itself goes last, so a run that stops half way is picked up again.
async function removeRoom(ctx: MutationCtx, { _id: roomId }: Doc<"rooms">, left: number): Promise<number> {
  const rounds = await ctx.db.query("rounds").withIndex("by_room", q => q.eq("roomId", roomId)).collect();
  for (const round of rounds) {
    if (left <= 0) return 0;
    const entries = await ctx.db.query("entries")
      .withIndex("by_round_player", q => q.eq("roundId", round._id)).take(left);
    for (const entry of entries) {
      await deletePicture(ctx, entry.storageId);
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

export const rooms = internalMutation({
  args: {},
  handler: async ctx => {
    const expired = await ctx.db.query("rooms")
      .withIndex("by_expiry", q => q.lte("expiresAt", Date.now())).take(ROOMS);
    let left = BUDGET;
    for (const room of expired) {
      left = await removeRoom(ctx, room, left);
      if (left <= 0) break;
    }
    if (left <= 0 || expired.length === ROOMS) await ctx.scheduler.runAfter(0, internal.expiry.rooms, {});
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
