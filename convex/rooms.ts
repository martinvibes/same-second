// Opening, joining and looking after a room. Expected refusals are returned as { problem }:
// a thrown error would undo the count of a wrong code, and production hides its message.
import { ConvexError, v, type ObjectType } from "convex/values";
import { cleanTarget } from "../shared/target";
import { mutation, query, type MutationCtx } from "./_generated/server";
import { enter, look } from "./door";
import * as limits from "./limits";
import * as players from "./players";
import { hostAwaySince, roomView, type RoomView } from "./roomView";
import { roundView, type RoundView } from "./roundView";
import { newcomer, target } from "./schema";
import { isRunning, WAIT_FOR_ROUND } from "./settle";

const who = { ...newcomer, playerKey: v.string() };
const seat = { code: v.string(), playerKey: v.string() };

function checkTimeZone(minutes: number) {
  if (!Number.isInteger(minutes) || minutes < -720 || minutes > 840) throw new ConvexError("Impossible time zone");
}

async function freeCode(ctx: MutationCtx): Promise<string | null> {
  for (let attempt = 0; attempt < 50; attempt++) {
    const code = String(Math.floor(Math.random() * 10_000)).padStart(4, "0");
    const room = await players.newestRoom(ctx, code);
    if (!room || room.expiresAt <= Date.now()) return code;
  }
  return null;
}

const opening = { target, isSample: v.boolean(), ...who };

/** Also used by samples.ts, which chooses the target itself. */
export async function openRoom(ctx: MutationCtx, { isSample, playerKey, ...args }: ObjectType<typeof opening>) {
  const keyHash = await players.hashKey(playerKey);
  checkTimeZone(args.tzOffsetMin);
  const checked = cleanTarget(args.target, new Date().toISOString().slice(0, 10));
  if ("problem" in checked) return { problem: checked.problem };
  const nickname = players.cleanNickname(args.nickname);
  if (!nickname) return players.NO_NICKNAME;
  const code = await freeCode(ctx);
  if (!code) return { problem: "Every code is in use. Try again in a minute." };
  if (!(await limits.spend(ctx, "createRoom", keyHash))) return limits.TOO_MANY_ROOMS;
  const hostSince = Date.now();
  const expiresAt = hostSince + limits.ROOM_LIFE_MS;
  const roomId = await ctx.db.insert("rooms", { code, target: checked.target, isSample, hostSince, expiresAt });
  const { device, tzOffsetMin } = args;
  const hostId = await ctx.db.insert("players", { roomId, nickname, keyHash, device, tzOffsetMin });
  await ctx.db.patch("rooms", roomId, { hostId });
  return { code };
}

export const create = mutation({ args: opening, handler: openRoom });

// A mutation, so that wrong codes can be counted.
export const peek = mutation({
  args: seat,
  handler: async (ctx, { code, playerKey }) => look(ctx, code, await players.hashKey(playerKey)),
});

export const join = mutation({
  args: { code: v.string(), ...who },
  handler: async (ctx, { code, playerKey, ...me }) => {
    const keyHash = await players.hashKey(playerKey);
    checkTimeZone(me.tzOffsetMin);
    return enter(ctx, code, keyHash, me);
  },
});

export const takeHost = mutation({
  args: seat,
  handler: async (ctx, { code, playerKey }) => {
    const { room, player } = await players.requirePlayer(ctx, code, playerKey);
    if (await isRunning(ctx, room._id)) return WAIT_FOR_ROUND;
    const since = hostAwaySince(room, await players.presence.listRoom(ctx, room._id));
    if (since === null || Date.now() - since < limits.HOST_AWAY_MS) return { problem: "The host is still here." };
    await ctx.db.patch("rooms", room._id, { hostId: player._id, hostSince: Date.now() });
    return { ok: true as const };
  },
});

export const removePlayer = mutation({
  args: { ...seat, playerId: v.id("players") },
  handler: async (ctx, { code, playerKey, playerId }) => {
    const { room, player } = await players.requirePlayer(ctx, code, playerKey);
    if (room.hostId !== player._id) return { problem: "Only the host can remove people." };
    if (playerId === player._id) return { problem: "You can't remove yourself." };
    if (await isRunning(ctx, room._id)) return WAIT_FOR_ROUND;
    const other = await ctx.db.get("players", playerId);
    if (other?.roomId !== room._id) throw new ConvexError("That person isn't in this room.");
    if (!other.removed) {
      await ctx.db.patch("players", playerId, { removed: true });
      // The component logs a warning about someone it has never seen.
      const seen = await players.presence.listRoom(ctx, room._id);
      if (seen.some(s => s.userId === playerId)) await players.presence.removeRoomUser(ctx, room._id, playerId);
    }
    return { ok: true as const };
  },
});

export const view = query({
  args: seat,
  handler: async (ctx, { code, playerKey }): Promise<(RoomView & RoundView) | null> => {
    const found = await players.currentPlayer(ctx, code, playerKey);
    if (!found) return null;
    const { room, player } = found;
    return { ...await roomView(ctx, room, player._id), ...await roundView(ctx, room._id, player._id) };
  },
});
