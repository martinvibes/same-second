import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

const app = v.union(v.literal("uber"), v.literal("bolt"), v.literal("booking"), v.literal("other"));

// The same shape as Target in shared/types.ts. Lengths and dates are checked in shared/target.ts.
export const target = v.union(
  v.object({
    kind: v.literal("ride"), app, appName: v.string(),
    pickup: v.string(), dropoff: v.string(), option: v.string(),
  }),
  v.object({
    kind: v.literal("hotel"), app, appName: v.string(), url: v.string(), hotelName: v.string(),
    checkIn: v.string(), checkOut: v.string(), guests: v.number(), option: v.string(),
  }),
);

export const device = v.union(v.literal("phone"), v.literal("laptop"));

// What someone says about themselves on the way in.
export const newcomer = { nickname: v.string(), device, tzOffsetMin: v.number() };

export default defineSchema({
  rooms: defineTable({
    code: v.string(),
    target,
    hostId: v.optional(v.id("players")), // the room is stored just before its host
    hostSince: v.number(), // a new host gets the same grace as the first
    isSample: v.boolean(),
    expiresAt: v.number(),
  }).index("by_code", ["code", "expiresAt"]),

  players: defineTable({
    roomId: v.id("rooms"),
    nickname: v.string(),
    keyHash: v.string(), // the key itself is never stored
    device,
    tzOffsetMin: v.number(),
    removed: v.optional(v.boolean()), // kept, so the same key can't walk back in
  })
    .index("by_room", ["roomId"])
    .index("by_room_key", ["roomId", "keyHash"]),
});
