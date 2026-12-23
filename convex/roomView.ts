// What a player sees of their room. Nothing here reads the clock, so the query stays cacheable.
import type { Infer } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { presence, roomPlayers } from "./players";
import type { device, target } from "./schema";

export type RoomView = {
  code: string; target: Infer<typeof target>; isSample: boolean; isHost: boolean; meId: Id<"players">;
  hostAwaySince: number | null;
  players: { playerId: Id<"players">; nickname: string; device: Infer<typeof device>; isHost: boolean; here: boolean }[];
};

type Seen = { userId: Id<"players">; online: boolean; lastDisconnected: number };

// When presence last saw the host leave, or null if the host is here.
export function hostAwaySince(room: Doc<"rooms">, seen: Seen[]): number | null {
  const host = seen.find(s => s.userId === room.hostId);
  if (!host) return room._creationTime; // never connected
  return host.online ? null : host.lastDisconnected;
}

export async function roomView(ctx: QueryCtx, room: Doc<"rooms">, me: Id<"players">): Promise<RoomView> {
  const seen = await presence.listRoom(ctx, room._id);
  const inside = await roomPlayers(ctx, room._id);
  return {
    code: room.code, target: room.target, isSample: room.isSample, isHost: room.hostId === me, meId: me,
    hostAwaySince: hostAwaySince(room, seen),
    players: inside.map(p => ({
      playerId: p._id, nickname: p.nickname, device: p.device, isHost: room.hostId === p._id,
      here: seen.some(s => s.userId === p._id && s.online),
    })),
  };
}
