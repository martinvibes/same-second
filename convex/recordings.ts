// A real round kept for the replay on the home page. Made by hand, from the command line:
//   npx convex run recordings:openRoom '{"code":"1234"}'          before asking the people in it
//   npx convex run recordings:createFromRound '{"code":"1234","number":1}'   once they've all said yes
import { v } from "convex/values";
import { internalMutation, mutation, query } from "./_generated/server";
import { askedAbout, asking, everyoneSaidYes, showableRound, utcDate } from "./consent";
import { newestRoom } from "./players";

const ALREADY = { problem: "This round is already recorded." };

export const openRoom = internalMutation({
  args: { code: v.string() },
  handler: async (ctx, { code }) => {
    const room = await newestRoom(ctx, code);
    if (!room || room.expiresAt <= Date.now()) return { problem: "No room has that code." };
    await ctx.db.patch("rooms", room._id, { recording: true });
    return { ok: true as const };
  },
});

// Apart from publishing the numbers, because a replay shows every price and when it came in.
export const agree = mutation({
  args: { ...asking, yes: v.boolean() },
  handler: async (ctx, { yes, ...args }) => {
    const asked = await askedAbout(ctx, args);
    if (!asked?.room.recording) return { problem: "This round isn't being recorded." };
    const { me, round } = asked;
    if (round.recorded) return ALREADY;
    await ctx.db.patch("rounds", round._id, { recording: { ...round.recording, [me]: yes } });
    return { ok: true as const };
  },
});

/** "Phone 1", "Phone 2", "Laptop": numbered only where there are several. */
function deviceNames(devices: ("phone" | "laptop")[]): string[] {
  return devices.map((device, i) => {
    const word = device === "phone" ? "Phone" : "Laptop";
    if (devices.filter(d => d === device).length === 1) return word;
    return `${word} ${devices.slice(0, i + 1).filter(d => d === device).length}`;
  });
}

export const createFromRound = internalMutation({
  args: { code: v.string(), number: v.number() },
  handler: async (ctx, { code, number }) => {
    const room = await newestRoom(ctx, code);
    const round = room && await showableRound(ctx, room, number);
    if (!round) return { problem: "There's no round there that could be shown." };
    if (!everyoneSaidYes(round.compared, round.recording)) return { problem: "Not everyone has said yes to a replay." };
    if (round.recorded) return ALREADY;

    const rows = await ctx.db.query("entries").withIndex("by_round_player", q => q.eq("roundId", round._id)).collect();
    // In the order they sat in the room, which is how the cards lie.
    const compared = round.playerIds.filter(id => round.compared.includes(id))
      .map(id => rows.find(row => row.playerId === id)!);
    const names = deviceNames(compared.map(row => row.entry!.device));
    const { kind, currency, gapMinor, gapPct, lowIds, excluded, absent } = round.verdict;
    await ctx.db.insert("recordings", {
      appName: room.target.appName, option: room.target.option, date: utcDate(round.goAt),
      revealMs: round.revealAt! - round.goAt,
      prices: compared.map((row, i) => ({
        name: names[i], amountMinor: row.entry!.amountMinor, lockedMs: row.lockedAt! - round.goAt,
        lowest: kind === "different" && lowIds.includes(row.playerId),
      })),
      verdict: { kind: kind as "different" | "same", currency: currency!, gapMinor, gapPct },
      leftOut: excluded.length + absent.length,
    });
    await ctx.db.patch("rounds", round._id, { recorded: true });
    return { ok: true as const };
  },
});

export const current = query({
  args: {},
  handler: async ctx => {
    const newest = await ctx.db.query("recordings").order("desc").first();
    if (!newest) return null;
    const { appName, option, date, revealMs, prices, verdict, leftOut } = newest;
    return { appName, option, date, revealMs, prices, verdict, leftOut };
  },
});
