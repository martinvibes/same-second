// Which rounds may be shown outside their room, whose yes that takes, and who has given it.
import { v, type ObjectType } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { currentPlayer } from "./players";
import { latestRound } from "./settle";

export const asking = { code: v.string(), playerKey: v.string(), number: v.number() };

type Answers = Doc<"rounds">["publishing"];

const CANT_SHOW = { problem: "This round can't be shown outside the room." };
const TOO_LATE = { problem: "The next round has started, so answers to this one are closed." };
export const REMOVED = {
  problem: "Someone we compared was removed from the room, so nothing more can be made public.",
};

/**
 * The room's newest round, if it's over and every price compared was read off a screen. Never one on
 * a sample. A yes only counts while its owner can still take it back: not once the next round has
 * started, and not once they've been removed.
 */
export async function showableRound(ctx: QueryCtx, room: Doc<"rooms">, number: number) {
  const round = await latestRound(ctx, room._id);
  if (round && number < round.number) return TOO_LATE;
  const ready = !room.isSample && round?.number === number && round.state === "revealed";
  if (!ready || !round.verdict?.publishable) return CANT_SHOW;
  const compared = round.verdict.compared as Id<"players">[];
  const people = await Promise.all(compared.map(id => ctx.db.get("players", id)));
  return { ...round, verdict: round.verdict, compared, someoneRemoved: people.some(p => !p || p.removed) };
}

/** The same, for someone whose own price was compared. Anyone else is told nothing about it. */
export async function askedAbout(ctx: QueryCtx, { code, playerKey, number }: ObjectType<typeof asking>) {
  const found = await currentPlayer(ctx, code, playerKey);
  if (!found) return CANT_SHOW;
  const round = await showableRound(ctx, found.room, number);
  if ("problem" in round) return round;
  const me = found.player._id;
  return round.compared.includes(me) ? { room: found.room, me, round } : CANT_SHOW;
}

export const everyoneSaidYes = (compared: Id<"players">[], answers: Answers) =>
  compared.every(id => answers?.[id] === true);

/** What someone may know of the answers: their own, who hasn't given one, and whether all are yes. Not who said no. */
export const answersFor = (me: Id<"players">, compared: Id<"players">[], answers: Answers) => ({
  mine: answers?.[me] ?? null,
  waiting: compared.filter(id => answers?.[id] === undefined),
  allYes: everyoneSaidYes(compared, answers),
});

export const utcDate = (ms: number) => new Date(ms).toISOString().slice(0, 10);
