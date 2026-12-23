// A picture on its way in. begin() gives out an address of ours with a ticket for one file. The file is
// stored in the same step that puts it on its row, so there's never a picture without an owner.
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { httpAction, internalMutation } from "./_generated/server";
import { takeDemo } from "./demo";
import { MAX_PICTURE_BYTES } from "./limits";
import { takePicture } from "./picture";
import { sha256 } from "./players";
import { NO_TICKET } from "./tickets";

// Any site may send here, as the ticket is what counts: the website can be on another address than the backend.
const OPEN = { "Access-Control-Allow-Origin": "*" };

const bytes = v.union(v.bytes(), v.null()); // null if there were too many
const to = v.union(v.object({ entryId: v.id("entries"), attempt: v.number() }), v.object({ demoId: v.id("demos") }));

/** Uses the ticket up, and says whose picture it's for. */
export const take = internalMutation({
  args: { ticket: v.string() },
  returns: v.union(to, v.null()),
  handler: async (ctx, { ticket }) => {
    const hash = await sha256(ticket);
    const row = await ctx.db.query("entries").withIndex("by_ticket", q => q.eq("ticket", hash)).unique();
    if (row) {
      await ctx.db.patch("entries", row._id, { ticket: undefined });
      const player = await ctx.db.get("players", row.playerId);
      return player && !player.removed ? { entryId: row._id, attempt: row.attempt } : null;
    }
    const demo = await ctx.db.query("demos").withIndex("by_ticket", q => q.eq("ticket", hash)).unique();
    if (demo) await ctx.db.patch("demos", demo._id, { ticket: undefined });
    return demo && { demoId: demo._id };
  },
});

/** Stores the picture and queues its reading, if it's still wanted. */
export const keep = internalMutation({
  args: { to, bytes },
  handler: (ctx, { to, bytes }) =>
    "demoId" in to ? takeDemo(ctx, to.demoId, bytes) : takePicture(ctx, to.entryId, to.attempt, bytes),
});

/** The file, or null if it's too big. It's believed about being too big, and otherwise read only until it is. */
async function readUpTo(request: Request, most: number): Promise<ArrayBuffer | null> {
  if (Number(request.headers.get("Content-Length")) > most) return null;
  const parts: BlobPart[] = [];
  const reader = request.body?.getReader();
  for (let size = 0; reader;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > most) {
      await reader.cancel();
      return null;
    }
    parts.push(value);
  }
  return new Blob(parts).arrayBuffer();
}

export const receive = httpAction(async (ctx, request) => {
  const ticket = new URL(request.url).searchParams.get("ticket");
  const to = ticket && await ctx.runMutation(internal.arrival.take, { ticket });
  if (!to) return Response.json(NO_TICKET, { status: 403, headers: OPEN });
  const bytes = await readUpTo(request, MAX_PICTURE_BYTES);
  const answer = await ctx.runMutation(internal.arrival.keep, { to, bytes });
  return Response.json(answer, { status: "ok" in answer ? 200 : bytes ? 400 : 413, headers: OPEN });
});

/** A browser asks first, before it sends a picture to another address. */
export const preflight = httpAction(async () => new Response(null, {
  status: 204,
  headers: { ...OPEN, "Access-Control-Allow-Methods": "POST", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Max-Age": "86400" },
}));
