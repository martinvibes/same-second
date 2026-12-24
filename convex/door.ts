// Letting in someone who has a code. Guessing codes is limited; people already inside aren't.
import type { ObjectType } from "convex/values";
import type { Target } from "../shared/types";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import * as limits from "./limits";
import * as players from "./players";
import type { newcomer } from "./schema";

async function knock(ctx: MutationCtx, code: string, keyHash: string) {
  const newest = await players.newestRoom(ctx, code);
  const room = newest && newest.expiresAt > Date.now() ? newest : null;
  const player = room && await players.findPlayer(ctx, room._id, keyHash);
  if (room && player && !player.removed) return { room, player };
  // Checked before anything is told, so a blocked guesser learns nothing from a right code.
  if (await limits.isBlocked(ctx, "wrongCode", keyHash)) return limits.TOO_MANY;
  if (!room && !(await limits.spend(ctx, "wrongCode", keyHash))) return limits.TOO_MANY;
  return { room, player };
}

// Who is in a room, and what someone new is told if it takes nobody else.
async function inRoom(ctx: MutationCtx, { _id, _creationTime }: Doc<"rooms">) {
  const ever = await players.everyone(ctx, _id);
  const inside = ever.filter(p => !p.removed);
  if (Date.now() - _creationTime >= limits.JOIN_WINDOW_MS) return { inside, shut: "This room has stopped taking new people." };
  if (ever.length >= limits.MAX_EVER) return { inside, shut: `This room has had ${limits.MAX_EVER} people. Open a new one.` };
  return { inside, shut: inside.length >= limits.MAX_PLAYERS && "This room is full." };
}

// Says nothing about addresses or people.
export async function look(ctx: MutationCtx, code: string, keyHash: string) {
  const found = await knock(ctx, code, keyHash);
  if ("problem" in found) return found;
  const { room, player } = found;
  if (!room) return { found: false as const };
  const { shut } = await inRoom(ctx, room);
  const { kind, appName }: Target = room.target;
  const removed = player?.removed === true; // the caller, whom the host doesn't want back
  return { found: true as const, kind, appName, open: !shut, shut: shut || null, removed };
}

export async function enter(
  ctx: MutationCtx, code: string, keyHash: string, me: ObjectType<typeof newcomer>,
): Promise<{ playerId: Id<"players"> } | { problem: string }> {
  const found = await knock(ctx, code, keyHash);
  if ("problem" in found) return found;
  const { room, player } = found;
  if (!room) return { problem: "No room has that code." };
  if (player) return player.removed ? { problem: "The host removed you from this room." } : { playerId: player._id };
  const { inside, shut } = await inRoom(ctx, room);
  if (shut) return { problem: shut };
  const nickname = players.cleanNickname(me.nickname);
  if (!nickname) return players.NO_NICKNAME;
  const taken = inside.find(p => players.sameName(p.nickname, nickname));
  if (taken) return { problem: `Someone here is already called ${taken.nickname}. Pick another name.` };
  if (!(await limits.spend(ctx, "join", keyHash))) return limits.TOO_MANY;
  const playerId = await ctx.db.insert("players", { ...me, roomId: room._id, nickname, keyHash });
  return { playerId };
}
