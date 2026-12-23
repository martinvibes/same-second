// What anyone may see. These two outlive their rooms, so nothing in them leads back to a room or its people.
import { defineTable } from "convex/server";
import { v } from "convex/values";
import { app } from "./validators";

export const publicRounds = defineTable({
  app, kind: v.union(v.literal("ride"), v.literal("hotel")), currency: v.string(),
  prices: v.number(), // how many were compared
  gapPct: v.number(), // above 0 whenever the prices differed
  date: v.string(), // YYYY-MM-DD in UTC
  // Every field, so that rounds of the same day aren't listed in the order they were published.
}).index("by_date", ["date", "gapPct", "app", "kind", "currency", "prices"]);

export const recordings = defineTable({
  appName: v.string(), option: v.string(), date: v.string(),
  revealMs: v.number(), // after GO, like lockedMs
  prices: v.array(v.object({
    name: v.string(), amountMinor: v.number(), lockedMs: v.number(), lowest: v.boolean(),
  })),
  verdict: v.object({
    kind: v.union(v.literal("different"), v.literal("same")),
    currency: v.string(), gapMinor: v.number(), gapPct: v.number(),
  }),
  leftOut: v.number(), // people who played and weren't compared
});
