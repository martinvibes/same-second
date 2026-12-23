// A round's numbers on /rounds: asking the people in it, publishing with the last yes, and the totals.
import { TableAggregate } from "@convex-dev/aggregate";
import { v } from "convex/values";
import { components } from "./_generated/api";
import type { DataModel, Doc } from "./_generated/dataModel";
import { mutation, query, type QueryCtx } from "./_generated/server";
import { answersFor, askedAbout, asking, everyoneSaidYes, REMOVED, utcDate } from "./consent";

const LATEST = 50;

const gaps = new TableAggregate<{ Key: number; DataModel: DataModel; TableName: "publicRounds" }>(
  components.aggregate, { sortKey: row => row.gapPct });

type Asked = Exclude<Awaited<ReturnType<typeof askedAbout>>, { problem: string }>;

// Everything that becomes public. The app is one of four words, never a name somebody typed.
async function publicLine(ctx: QueryCtx, { room, round }: Asked) {
  const { verdict, compared } = round;
  const low = await ctx.db.query("entries")
    .withIndex("by_round_player", q => q.eq("roundId", round._id).eq("playerId", verdict.lowIds[0] as Asked["me"])).unique();
  // A gap too small for one decimal is still a gap, so it keeps its first digit.
  const gapPct = verdict.gapPct || Number((verdict.gapMinor / low!.entry!.amountMinor * 100).toPrecision(1));
  return {
    app: room.target.app, kind: room.target.kind, currency: verdict.currency!, prices: compared.length, gapPct,
    date: utcDate(round.goAt),
  };
}

/** What someone is asked under the result, or null if this round isn't theirs to answer for. */
export const question = query({
  args: asking,
  handler: async (ctx, args) => {
    const asked = await askedAbout(ctx, args);
    if ("problem" in asked) return null;
    const { room, me, round } = asked;
    return {
      line: await publicLine(ctx, asked),
      ...answersFor(me, round.compared, round.publishing), isPublic: round.published ?? false,
      someoneRemoved: round.someoneRemoved,
      replay: room.recording
        ? { ...answersFor(me, round.compared, round.recording), isRecorded: round.recorded ?? false } : null,
    };
  },
});

export const agree = mutation({
  args: { ...asking, yes: v.boolean() },
  handler: async (ctx, { yes, ...args }) => {
    const asked = await askedAbout(ctx, args);
    if ("problem" in asked) return asked;
    const { me, round } = asked;
    // Nothing in the public row leads back here, so it can't be found again to take down.
    if (round.published) return yes ? { ok: true as const } : { problem: "This round is already public." };
    if (round.someoneRemoved) return REMOVED;
    const publishing = { ...round.publishing, [me]: yes };
    const published = everyoneSaidYes(round.compared, publishing);
    await ctx.db.patch("rounds", round._id, { publishing, published });
    if (published) {
      const id = await ctx.db.insert("publicRounds", { ...await publicLine(ctx, asked), shuffle: Math.random() });
      await gaps.insert(ctx, (await ctx.db.get("publicRounds", id))!);
    }
    return { ok: true as const };
  },
});

export const stats = query({
  args: {},
  handler: async ctx => {
    const rounds = await gaps.count(ctx);
    const withGap = await gaps.count(ctx, { bounds: { lower: { key: 0, inclusive: false } } });
    return { rounds, withGap, middleGapPct: rounds ? (await gaps.at(ctx, Math.floor(rounds / 2))).key : null };
  },
});

const shown = ({ app, kind, currency, prices, gapPct, date }: Doc<"publicRounds">) =>
  ({ app, kind, currency, prices, gapPct, date });

export const latest = query({
  args: {},
  handler: async ctx =>
    (await ctx.db.query("publicRounds").withIndex("by_date").order("desc").take(LATEST)).map(shown),
});
