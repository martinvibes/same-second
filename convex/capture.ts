// Getting a price in: a picture or typing, then confirming. Every deadline is checked on the
// server's clock, whether or not its scheduled run has happened.
import { ConvexError, v } from "convex/values";
import { buildEntry } from "../shared/match";
import { mutation } from "./_generated/server";
import { rateLimiter, SLOW_DOWN } from "./limits";
import { takePicture } from "./picture";
import { settle } from "./settle";
import { LOCKED, MOVED_ON, myEntry, myTurn, TIME_UP, tidy, TOO_LONG, whoIs } from "./turn";
import { edits } from "./validators";

const seat = { code: v.string(), playerKey: v.string() };
const own = { entryId: v.id("entries"), playerKey: v.string() };
const ok = { ok: true as const };

// A new attempt: the earlier picture and what was read from it are gone.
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
    const next = { roundId: round._id, playerId: player._id, attempt, status: "sending" as const, pickedAt: now };
    if (row?.storageId) await ctx.storage.delete(row.storageId);
    if (row) await ctx.db.replace("entries", row._id, next);
    const entryId = row?._id ?? await ctx.db.insert("entries", next);
    return { entryId, attempt, uploadUrl: await ctx.storage.generateUploadUrl() };
  },
});

export const finish = mutation({
  args: { ...own, attempt: v.number(), storageId: v.id("_storage") },
  handler: async (ctx, { entryId, playerKey, attempt, storageId }) => {
    const { row } = await myEntry(ctx, entryId, playerKey);
    if (!(await ctx.db.system.get("_storage", storageId))) return { problem: "That picture didn't arrive. Try again." };
    // Checked before anything is deleted, so nobody can remove a picture by naming it.
    const used = await ctx.db.query("entries").withIndex("by_storage", q => q.eq("storageId", storageId)).first();
    if (used) return { problem: "That picture was already sent." };
    if (attempt > row.attempt) throw new ConvexError("No such attempt");
    if (attempt === row.attempt && row.status === "sending") return takePicture(ctx, row, storageId);
    // Not wanted: there is a newer picture, the price is in, or time ran out.
    await ctx.storage.delete(storageId);
    const late = attempt === row.attempt && row.status === "out";
    return late ? { problem: "That arrived too late for this round." } : ok;
  },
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
    // What's being agreed to must still be what's there, such as after a retake in a second tab.
    if (attempt !== row.attempt) return { problem: "That price has changed. Check it again." };
    if (row.status === "out") return MOVED_ON;
    if (row.status !== "check") return { problem: "That price isn't ready to confirm yet." };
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
