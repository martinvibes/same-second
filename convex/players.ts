// Who is who in a room.
import { Presence } from "@convex-dev/presence";
import { ConvexError } from "convex/values";
import { cleanText, visibleText } from "../shared/text";
import { components } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";

export const presence = new Presence<Id<"rooms">, Id<"players">>(components.presence);

export async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

// Only this hash is stored or compared.
export async function hashKey(playerKey: string): Promise<string> {
  if (!/^[0-9a-f]{64}$/.test(playerKey)) throw new ConvexError("Badly formed player key");
  return sha256(playerKey);
}

// A code can come round again, so it means the newest room that had it.
export function newestRoom(ctx: QueryCtx, code: string) {
  return ctx.db.query("rooms").withIndex("by_code", q => q.eq("code", code)).order("desc").first();
}

export async function freeCode(ctx: QueryCtx): Promise<string | null> {
  for (let attempt = 0; attempt < 50; attempt++) {
    const code = String(Math.floor(Math.random() * 10_000)).padStart(4, "0");
    const room = await newestRoom(ctx, code);
    if (!room || room.expiresAt <= Date.now()) return code;
  }
  return null;
}

export function findPlayer(ctx: QueryCtx, roomId: Id<"rooms">, keyHash: string) {
  return ctx.db.query("players").withIndex("by_room_key", q => q.eq("roomId", roomId).eq("keyHash", keyHash)).unique();
}

export async function currentPlayer(ctx: QueryCtx, code: string, playerKey: string) {
  const keyHash = await hashKey(playerKey);
  const room = await newestRoom(ctx, code);
  const player = room && await findPlayer(ctx, room._id, keyHash);
  return room && player && !player.removed ? { room, player } : null;
}

export async function requirePlayer(ctx: QueryCtx, code: string, playerKey: string) {
  const found = await currentPlayer(ctx, code, playerKey);
  if (!found) throw new ConvexError("You're not in this room.");
  return found;
}

/** Everyone who was ever in it, those the host removed included. */
export const everyone = (ctx: QueryCtx, roomId: Id<"rooms">) =>
  ctx.db.query("players").withIndex("by_room", q => q.eq("roomId", roomId)).collect();

export const roomPlayers = async (ctx: QueryCtx, roomId: Id<"rooms">) =>
  (await everyone(ctx, roomId)).filter(p => !p.removed);

export const NO_NICKNAME = { problem: "Type a nickname." };

// 1 to 20 characters, or "" if nothing would show. An emoji made of several parts stays whole.
export function cleanNickname(typed: string): string {
  let name = "";
  let count = 0;
  for (const { segment } of new Intl.Segmenter().segment(cleanText(typed))) {
    // The second bound stops one "character" made of hundreds of accent marks.
    if (count++ === 20 || name.length + segment.length > 80) break;
    name += segment;
  }
  return visibleText(name) ? name.trim() : "";
}

export const sameName = (a: string, b: string) => visibleText(a).toLowerCase() === visibleText(b).toLowerCase();
