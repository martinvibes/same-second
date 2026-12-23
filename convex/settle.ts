// The one place a round is moved on: whoever is overdue is put out, and once everyone is
// settled the round is judged and revealed. Running it twice changes nothing.
import { v } from "convex/values";
import type { Absent, Entry } from "../shared/types";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, type MutationCtx, type QueryCtx } from "./_generated/server";
import { HARD_STOP_MS, PICTURE_LIFE_MS, REVEAL_DELAY_MS, UPLOAD_GRACE_MS } from "./limits";
import { judge } from "./verdict";

export const WAIT_FOR_ROUND = { problem: "Wait until this round ends." };

/** Why an entry is out of time at `now`, or null if it still has some or is already settled. */
export function overdue(
  entry: Pick<Doc<"entries">, "status" | "confirmBy"> | null, captureEndsAt: number, now: number,
): Absent["why"] | null {
  const hardStop = captureEndsAt + HARD_STOP_MS;
  const rules = {
    none: [captureEndsAt, "missing"],
    retake: [captureEndsAt, "unreadable"],
    sending: [captureEndsAt + UPLOAD_GRACE_MS, "late"],
    reading: [hardStop, "unreadable"],
    check: [Math.min(entry?.confirmBy ?? hardStop, hardStop), "unconfirmed"],
  } as const;
  const status = entry?.status ?? "none";
  if (status === "locked" || status === "out") return null;
  const [deadline, why] = rules[status];
  return now >= deadline ? why : null;
}

export function latestRound(ctx: QueryCtx, roomId: Id<"rooms">) {
  return ctx.db.query("rounds").withIndex("by_room", q => q.eq("roomId", roomId)).order("desc").first();
}

// Must not throw on odd data: a scheduled run that fails isn't tried again.
export async function settle(ctx: MutationCtx, roundId: Id<"rounds">, now: number): Promise<void> {
  const round = await ctx.db.get("rounds", roundId);
  if (!round || round.state === "revealed") return;
  const rows = await ctx.db.query("entries").withIndex("by_round_player", q => q.eq("roundId", roundId)).collect();
  const entries: Entry[] = [];
  const absent: Absent[] = [];
  let open = false;
  for (const playerId of round.playerIds) {
    const row = rows.find(r => r.playerId === playerId) ?? null;
    if (row?.status === "locked" && row.entry) {
      entries.push(row.entry);
      continue;
    }
    // "locked" with no price can't happen, but mustn't hold the round open if it ever does.
    const settled = row?.status === "out" || row?.status === "locked";
    const why = settled ? row.why ?? "unreadable" : overdue(row, round.captureEndsAt, now);
    if (!why) {
      open = true;
      continue;
    }
    if (!row) await ctx.db.insert("entries", { roundId, playerId, attempt: 0, status: "out", why });
    else if (row.status !== "out") await ctx.db.patch("entries", row._id, { status: "out", why });
    const player = await ctx.db.get("players", playerId);
    absent.push({ playerId, nickname: player?.nickname ?? "", why });
  }
  if (open) return;
  const verdict = judge(entries, absent, round.goAt);
  const revealAt = now + REVEAL_DELAY_MS;
  await ctx.db.patch("rounds", roundId, { state: "revealed", revealAt, verdict });
  await ctx.scheduler.runAt(revealAt + PICTURE_LIFE_MS, internal.cleanup.wipe, { roundId });
}

// No deadline falls before capture closes. Until then, leaving everyone else's rows unread means
// people sending at the same instant don't clash.
export async function settleIfDue(ctx: MutationCtx, roundId: Id<"rounds">, now: number): Promise<void> {
  const round = await ctx.db.get("rounds", roundId);
  if (round && now >= round.captureEndsAt) await settle(ctx, roundId, now);
}

export async function isRunning(ctx: MutationCtx, roomId: Id<"rooms">): Promise<boolean> {
  const round = await latestRound(ctx, roomId);
  if (!round) return false;
  // Deadlines count even if their scheduled run hasn't happened.
  await settle(ctx, round._id, Date.now());
  return (await ctx.db.get("rounds", round._id))!.state === "running";
}

export const run = internalMutation({
  args: { roundId: v.id("rounds"), at: v.number() },
  // The later of the two, so a clock a few milliseconds behind can't leave a round stuck.
  handler: (ctx, { roundId, at }) => settle(ctx, roundId, Math.max(at, Date.now())),
});
