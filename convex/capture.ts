// Getting a price in: a picture (begin, then send) or typing, then confirming. Every deadline
// is checked on the server's clock, whether or not its scheduled run has happened.
import { v } from "convex/values";
import { buildEntry } from "../shared/match";
import { mutation } from "./_generated/server";
import { rateLimiter, SLOW_DOWN } from "./limits";
import { takePicture } from "./picture";
import { settle } from "./settle";
import { cantConfirm, LOCKED, MOVED_ON, myEntry, myTurn, TIME_UP, tidy, TOO_LONG, whoIs } from "./turn";
import { edits } from "./validators";

const seat = { code: v.string(), playerKey: v.string() };
const own = { entryId: v.id("entries"), playerKey: v.string() };
const ok = { ok: true as const };

// A new attempt: the earlier picture is gone. What was read from it stays until the new one arrives, see cantConfirm.
export const begin = mutation({
  args: seat,
  handler: async (ctx, { code, playerKey }) => {
    const turn = await myTurn(ctx, code, playerKey);
    if (turn.problem !== undefined) return { problem: turn.problem };
    const { player, round, row } = turn;
    const now = Date.now();
    if (row?.status === "locked") return LOCKED;
    if (now >= round.captureEndsAt) return TIME_UP;
    if (row?.status === "out" || round.state === "revealed") return MOVED_ON;
    if (!(await rateLimiter.limit(ctx, "screenshot", { key: player._id })).ok) return SLOW_DOWN;
    const attempt = (row?.attempt ?? 0) + 1;
    const raw = row?.status === "check" ? row.raw : undefined;
    const next = { roundId: round._id, playerId: player._id, attempt, status: "sending" as const, pickedAt: now, raw };
    if (row?.storageId) await ctx.storage.delete(row.storageId);
    if (row) await ctx.db.replace("entries", row._id, next);
    const entryId = row?._id ?? await ctx.db.insert("entries", next);
    return { entryId, attempt };
  },
});

// The picture comes as an argument, so nothing runs until all of it is here, however slow the phone.
export const send = mutation({
  args: { ...own, attempt: v.number(), bytes: v.bytes() },
  handler: async (ctx, { entryId, playerKey, attempt, bytes }) =>
    takePicture(ctx, (await myEntry(ctx, entryId, playerKey)).row, attempt, bytes),
});

// For when the reading is down or wrong. After 90 seconds, only for a picture still under way.
export const typeInstead = mutation({
  args: { ...seat, edits },
  handler: async (ctx, { code, playerKey, edits }) => {
    const turn = await myTurn(ctx, code, playerKey);
    if (turn.problem !== undefined) return { problem: turn.problem };
    const { room, player, round, row } = turn;
    const now = Date.now();
    if (row?.status === "locked") return LOCKED;
    if (row?.status === "out" || round.state === "revealed") return now >= round.captureEndsAt ? TIME_UP : MOVED_ON;
    const typed = tidy(edits);
    if (!typed) return TOO_LONG;
    const entry = buildEntry(room.target, null, typed, whoIs(player));
    if ("problem" in entry) return entry;
    const locked = { status: "locked" as const, entry, lockedAt: now };
    if (row) await ctx.db.patch("entries", row._id, locked);
    else await ctx.db.insert("entries",
      { roundId: round._id, playerId: player._id, attempt: 0, pickedAt: now, ...locked });
    await settle(ctx, round._id, now);
    return ok;
  },
});

export const confirm = mutation({
  args: { ...own, attempt: v.number(), edits },
  handler: async (ctx, { entryId, playerKey, attempt, edits }) => {
    const { player, row, round } = await myEntry(ctx, entryId, playerKey);
    if (row.status === "locked") return ok;
    const no = cantConfirm(row, attempt);
    if (no) return no;
    const typed = tidy(edits);
    if (!typed) return TOO_LONG;
    const { target } = (await ctx.db.get("rooms", round.roomId))!;
    const entry = buildEntry(target, row.raw ?? null, typed, whoIs(player));
    if ("problem" in entry) return entry;
    await ctx.db.patch("entries", entryId, { status: "locked", entry, lockedAt: Date.now() });
    await settle(ctx, round._id, Date.now());
    return ok;
  },
});
