// Whose entry a call is about, and what the owner sends with it.
import { ConvexError, type Infer } from "convex/values";
import { cleanText } from "../shared/text";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import { MAX_TEXT } from "./limits";
import { hashKey, requirePlayer } from "./players";
import { latestRound, settleIfDue } from "./settle";
import type { edits } from "./validators";

export const LOCKED = { problem: "Your price is already locked in." };
export const MOVED_ON = { problem: "This round has moved on without your price." };
export const TIME_UP = { problem: "The 90 seconds are up." };

const findRow = (ctx: MutationCtx, roundId: Id<"rounds">, playerId: Id<"players">) =>
  ctx.db.query("entries").withIndex("by_round_player", q => q.eq("roundId", roundId).eq("playerId", playerId)).unique();

/** The caller's place in the room's round, once GO has passed, with every deadline applied. */
export async function myTurn(ctx: MutationCtx, code: string, playerKey: string) {
  const { room, player } = await requirePlayer(ctx, code, playerKey);
  const latest = await latestRound(ctx, room._id);
  if (latest && !latest.playerIds.includes(player._id)) {
    return { problem: "This round started before you joined. You're in the next one." };
  }
  if (!latest || Date.now() < latest.goAt) return { problem: "Wait for GO." };
  await settleIfDue(ctx, latest._id, Date.now());
  const round = (await ctx.db.get("rounds", latest._id))!;
  return { room, player, round, row: await findRow(ctx, round._id, player._id) };
}

/** The caller's own entry, with every deadline applied. Anyone else learns nothing from the error. */
export async function myEntry(ctx: MutationCtx, entryId: Id<"entries">, playerKey: string) {
  const keyHash = await hashKey(playerKey);
  const found = await ctx.db.get("entries", entryId);
  const player = found && await ctx.db.get("players", found.playerId);
  if (!found || player?.keyHash !== keyHash || player.removed) throw new ConvexError("That isn't your entry.");
  await settleIfDue(ctx, found.roundId, Date.now());
  const row = (await ctx.db.get("entries", entryId))!;
  return { player, row, round: (await ctx.db.get("rounds", row.roundId))! };
}

export const whoIs = ({ _id, nickname, device, tzOffsetMin }: Doc<"players">) =>
  ({ playerId: _id, nickname, device, tzOffsetMin });

/** Why the price read for `attempt` can't be locked in now, or null. */
export function cantConfirm(row: Doc<"entries">, attempt: number) {
  // On a slow connection someone can confirm what they see after picking another picture. Until that
  // one arrives, the price they saw still stands.
  if (row.status === "sending" && attempt === row.attempt - 1) return null;
  // What's being agreed to must still be what's there, such as after a retake in a second tab.
  if (attempt !== row.attempt) return { problem: "That price has changed. Check it again." };
  if (row.status === "out") return MOVED_ON;
  return row.status === "check" ? null : { problem: "That price isn't ready to confirm yet." };
}

/** Kept short, and the option cleaned: others can end up reading it. */
export function tidy(typed: Infer<typeof edits>): Infer<typeof edits> | null {
  const { priceText, currency, option } = typed;
  if ([priceText, currency, option].some(text => text !== undefined && text.length > MAX_TEXT)) return null;
  return option === undefined ? typed : { ...typed, option: cleanText(option) };
}

export const TOO_LONG = { problem: "That's too long." };
