// Which rounds may be shown outside their room, whose yes that takes, and who has given it.
import { v, type ObjectType } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { currentPlayer } from "./players";

export const asking = { code: v.string(), playerKey: v.string(), number: v.number() };

type Answers = Doc<"rounds">["publishing"];

/** The round, if it's over and every price compared was read off a screen. Never one on a sample. */
export async function showableRound(ctx: QueryCtx, room: Doc<"rooms">, number: number) {
  const round = await ctx.db.query("rounds")
    .withIndex("by_room", q => q.eq("roomId", room._id).eq("number", number)).unique();
  if (room.isSample || round?.state !== "revealed" || !round.verdict?.publishable) return null;
  return { ...round, verdict: round.verdict, compared: round.verdict.compared as Id<"players">[] };
}

/** The same, for someone whose own price was compared. Null tells anyone else nothing. */
export async function askedAbout(ctx: QueryCtx, { code, playerKey, number }: ObjectType<typeof asking>) {
  const found = await currentPlayer(ctx, code, playerKey);
  const round = found && await showableRound(ctx, found.room, number);
  return round?.compared.includes(found!.player._id) ? { room: found!.room, me: found!.player._id, round } : null;
}

export const everyoneSaidYes = (compared: Id<"players">[], answers: Answers) =>
  compared.every(id => answers?.[id] === true);

/** What someone may know of the answers: their own, and who hasn't given one. Not who said no. */
export const answersFor = (me: Id<"players">, compared: Id<"players">[], answers: Answers) => ({
  mine: answers?.[me] ?? null,
  waiting: compared.filter(id => answers?.[id] === undefined),
});

export const utcDate = (ms: number) => new Date(ms).toISOString().slice(0, 10);
