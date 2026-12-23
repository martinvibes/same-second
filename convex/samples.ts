// Hotels to try, for one person with two devices. Each is added or renewed by hand, after someone has
// just seen a phone-only price there (`lastSeenAt` is in milliseconds):
// npx convex run samples:upsert '{"name":"…","city":"…","url":"https://www.booking.com/hotel/…","room":"…","lastSeenAt":…}'
import { ConvexError, v } from "convex/values";
import { sampleDates } from "../shared/sampleDates";
import { cleanTarget } from "../shared/target";
import { cleanText, visibleText } from "../shared/text";
import type { Target } from "../shared/types";
import type { Doc } from "./_generated/dataModel";
import { internalMutation, mutation, query } from "./_generated/server";
import { openRoom } from "./rooms";
import { newcomer } from "./schema";

const DAY_MS = 86_400_000;
const LISTED_MS = 14 * DAY_MS; // after this it has to be seen again

const targetOf = ({ name, url, room }: Pick<Doc<"samples">, "name" | "url" | "room">, now: number): Target => ({
  kind: "hotel", app: "booking", appName: "Booking.com", url, hotelName: name, option: room, guests: 2, ...sampleDates(now),
});

export const upsert = internalMutation({
  args: { name: v.string(), city: v.string(), url: v.string(), room: v.string(), lastSeenAt: v.number() },
  handler: async (ctx, { city: typed, lastSeenAt, ...hotel }) => {
    const now = Date.now();
    const checked = cleanTarget(targetOf(hotel, now), new Date(now).toISOString().slice(0, 10));
    if ("problem" in checked) throw new ConvexError(checked.problem);
    const { url, hotelName: name, option: room } = checked.target as Extract<Target, { kind: "hotel" }>;
    const city = cleanText(typed);
    if (!visibleText(city)) throw new ConvexError("Type the city.");
    // The second one catches seconds given as milliseconds.
    if (lastSeenAt > now || lastSeenAt < now - 365 * DAY_MS) throw new ConvexError("lastSeenAt must be in the past year, in milliseconds.");
    const sample = { name, city, url, room, lastSeenAt };
    const known = await ctx.db.query("samples").withIndex("by_url", q => q.eq("url", url)).unique();
    if (!known) return ctx.db.insert("samples", sample);
    await ctx.db.patch("samples", known._id, sample);
    return known._id;
  },
});

/** Newest first. The link and the room aren't told: the server fills them in when a room is opened. */
export const list = query({
  args: {},
  handler: async ctx => {
    const samples = await ctx.db.query("samples")
      .withIndex("by_last_seen", q => q.gte("lastSeenAt", Date.now() - LISTED_MS)).order("desc").take(10);
    return samples.map(({ _id, name, city, lastSeenAt }) => ({ id: _id, name, city, lastSeenAt }));
  },
});

/** A room on one of them. That it's a sample, and so never counted, is decided here and not by the browser. */
export const open = mutation({
  args: { sampleId: v.id("samples"), ...newcomer, playerKey: v.string() },
  handler: async (ctx, { sampleId, ...me }): Promise<Awaited<ReturnType<typeof openRoom>>> => {
    const now = Date.now();
    const sample = await ctx.db.get("samples", sampleId);
    if (!sample || sample.lastSeenAt < now - LISTED_MS) return { problem: "That hotel is no longer on our list. Pick another." };
    return openRoom(ctx, { target: targetOf(sample, now), isSample: true, ...me });
  },
});
