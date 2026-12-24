// The reader on its own: one screenshot, no room, and what was copied off it, for its sender only.
// The picture goes once it has been read, and everything else an hour after it began (demoReading.ts).
import { Workpool } from "@convex-dev/workpool";
import { v } from "convex/values";
import { components, internal } from "./_generated/api";
import { mutation, query } from "./_generated/server";
import { addressHash } from "./address";
import { DEMO_LIFE_MS, spend, TOO_MANY_DEMOS } from "./limits";
import { asPicture, TWICE } from "./picture";
import { hashKey } from "./players";

const GONE = { problem: "That picture was replaced or took too long. Send it again." };

const readers = new Workpool(components.demoReaders, { maxParallelism: 3 });

export const begin = mutation({
  args: { playerKey: v.string() },
  handler: async (ctx, { playerKey }) => {
    const keyHash = await hashKey(playerKey);
    if (!(await spend(ctx, "demo", keyHash))) return TOO_MANY_DEMOS;
    const demoId = await ctx.db.insert("demos", { keyHash, status: "sending" });
    await ctx.scheduler.runAfter(DEMO_LIFE_MS, internal.demoReading.forget, { demoId });
    return { demoId };
  },
});

/** The picture: refused at once, or stored and queued to be read. */
export const send = mutation({
  args: { demoId: v.id("demos"), playerKey: v.string(), bytes: v.bytes() },
  handler: async (ctx, { demoId, playerKey, bytes }) => {
    const keyHash = await hashKey(playerKey);
    const row = await ctx.db.get("demos", demoId);
    if (row?.keyHash !== keyHash || row.status !== "sending") return GONE;
    const picture = asPicture(bytes);
    if ("problem" in picture) {
      await ctx.db.delete("demos", demoId);
      return picture;
    }
    // The address goes on the row and not into the job, whose arguments Convex keeps for 7 days.
    await ctx.db.patch("demos", demoId, {
      status: "reading", storageId: await ctx.storage.store(picture), address: await addressHash(ctx) ?? undefined,
    });
    await readers.enqueueAction(ctx, internal.demoReading.read, { demoId },
      { retry: TWICE, onComplete: internal.demoReading.onRead, context: { demoId } });
    return { ok: true as const };
  },
});

export const mine = query({
  args: { demoId: v.id("demos"), playerKey: v.string() },
  handler: async (ctx, { demoId, playerKey }) => {
    const keyHash = await hashKey(playerKey);
    const row = await ctx.db.get("demos", demoId);
    return row?.keyHash === keyHash ? { status: row.status, raw: row.raw ?? null } : null;
  },
});
