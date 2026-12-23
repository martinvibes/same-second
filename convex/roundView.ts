// What a player sees of the rounds. Fields are copied one by one, so nothing added to a stored
// entry later can slip out. Pictures are never sent, and a reading only to its owner.
import type { Doc, Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { pattern } from "./verdict";
import type { Entry, Verdict } from "../shared/types";

type Shown = "waiting" | "sending" | "sent" | "locked" | "out";
const SHOWN: Record<Doc<"entries">["status"], Shown> = {
  sending: "sending", reading: "sent", check: "sent", retake: "waiting", locked: "locked", out: "out",
};

const priceOf = (e: Entry) => ({
  playerId: e.playerId, nickname: e.nickname, device: e.device, amountMinor: e.amountMinor, isRange: e.isRange,
  currency: e.currency, taxes: e.taxes, clock: e.clock, typed: e.typed, labels: e.labels,
});

const mineOf = (row: Doc<"entries">) => ({
  entryId: row._id, attempt: row.attempt, status: row.status, why: row.why ?? null,
  confirmBy: row.confirmBy ?? null, raw: row.raw ?? null, entry: row.entry ?? null, aiDown: row.aiDown ?? false,
});

async function current(ctx: QueryCtx, round: Doc<"rounds">, me: Id<"players">) {
  const rows = await ctx.db.query("entries").withIndex("by_round_player", q => q.eq("roundId", round._id)).collect();
  const byPlayer = new Map(rows.map(r => [r.playerId, r]));
  const mine = byPlayer.get(me);
  const { number, state, goAt, captureEndsAt, verdict, playerIds } = round;
  return {
    number, state, goAt, captureEndsAt, revealAt: round.revealAt ?? null, playing: playerIds.includes(me),
    statuses: playerIds.map(playerId => {
      const row = byPlayer.get(playerId);
      return { playerId, status: row ? SHOWN[row.status] : "waiting" as const };
    }),
    mine: mine ? mineOf(mine) : null,
    result: state === "revealed" && verdict ? {
      verdict: verdict as Verdict,
      prices: playerIds.flatMap(id => {
        const row = byPlayer.get(id);
        return row?.status === "locked" && row.entry ? [priceOf(row.entry)] : [];
      }),
    } : null,
  };
}

export async function roundView(ctx: QueryCtx, roomId: Id<"rooms">, me: Id<"players">) {
  const rounds = await ctx.db.query("rounds").withIndex("by_room", q => q.eq("roomId", roomId)).collect();
  // Removed people too: they keep their name in rounds they played.
  const everyone = await ctx.db.query("players").withIndex("by_room", q => q.eq("roomId", roomId)).collect();
  const names = Object.fromEntries(everyone.map(p => [p._id, p.nickname]));
  const latest = rounds.at(-1);
  return {
    round: latest ? await current(ctx, latest, me) : null,
    history: rounds.slice(0, -1).flatMap(({ number, goAt, verdict }) =>
      verdict ? [{ number, goAt, kind: verdict.kind, gapPct: verdict.gapPct }] : []),
    pattern: pattern(rounds.flatMap(r => r.verdict ? [r.verdict as Verdict] : []), names),
  };
}

export type RoundView = Awaited<ReturnType<typeof roundView>>;
