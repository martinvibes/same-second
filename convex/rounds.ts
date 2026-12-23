// Starting a round: the shared GO time, who plays, and when its deadlines are checked.
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { mutation } from "./_generated/server";
import * as limits from "./limits";
import { requirePlayer, roomPlayers } from "./players";
import { isRunning, latestRound } from "./settle";

export const start = mutation({
  args: { code: v.string(), playerKey: v.string() },
  handler: async (ctx, { code, playerKey }) => {
    const { room, player } = await requirePlayer(ctx, code, playerKey);
    if (room.hostId !== player._id) return { problem: "Only the host can start." };
    if (room.expiresAt <= Date.now()) return { problem: "This room has closed. Open a new one." };
    // Settles an overdue round first, so a room can never be stuck.
    const running = await isRunning(ctx, room._id);
    const last = await latestRound(ctx, room._id);
    // Until the cards flip, this is still the same round.
    if (last && (running || Date.now() < last.revealAt!)) return { goAt: last.goAt };
    // Or the sweep could delete a round half way through.
    if (room.expiresAt - Date.now() < limits.LAST_START_MS) {
      return { problem: "This room closes in a few minutes. Open a new one." };
    }
    if (last && last.number >= limits.MAX_ROUNDS) {
      return { problem: "This room has played 50 rounds. Start a new one." };
    }
    const playerIds = (await roomPlayers(ctx, room._id)).map(p => p._id);
    if (playerIds.length < 2) return { problem: "You need one more device to start." };

    const goAt = Date.now() + limits.GO_DELAY_MS;
    const captureEndsAt = goAt + limits.CAPTURE_MS;
    const number = (last?.number ?? 0) + 1;
    const roundId = await ctx.db.insert("rounds",
      { roomId: room._id, number, state: "running", playerIds, goAt, captureEndsAt });
    for (const extra of [0, limits.UPLOAD_GRACE_MS, limits.HARD_STOP_MS]) {
      const at = captureEndsAt + extra;
      await ctx.scheduler.runAt(at, internal.settle.run, { roundId, at });
    }
    return { goAt };
  },
});
