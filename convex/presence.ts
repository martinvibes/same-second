// Who has the room open. The package's own hook isn't used: it hands every user id to everyone,
// and the player key must never go there.
import { ConvexError, v } from "convex/values";
import { mutation } from "./_generated/server";
import { HEARTBEAT_MS, rateLimiter } from "./limits";
import { currentPlayer, presence } from "./players";

export const heartbeat = mutation({
  args: { code: v.string(), playerKey: v.string(), sessionId: v.string() },
  handler: async (ctx, { code, playerKey, sessionId }) => {
    if (!sessionId || sessionId.length > 64) throw new ConvexError("Badly formed tab id");
    const found = await currentPlayer(ctx, code, playerKey);
    if (!found) return null;
    const { room, player } = found;
    // Unlimited, one player could open thousands of tabs and make removing them too big to run.
    const { ok } = await rateLimiter.limit(ctx, "heartbeat", { key: player._id });
    if (!ok) throw new ConvexError("Too many heartbeats");
    // The component wants one owner per tab id, and a tab can move to another room.
    const session = `${player._id}:${sessionId}`;
    const { sessionToken } = await presence.heartbeat(ctx, room._id, player._id, session, HEARTBEAT_MS);
    return { sessionToken };
  },
});

export const disconnect = mutation({
  args: { sessionToken: v.string() },
  handler: (ctx, { sessionToken }) => presence.disconnect(ctx, sessionToken),
});
