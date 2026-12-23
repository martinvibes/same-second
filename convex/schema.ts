import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { publicRounds, recordings } from "./publicTables";
import { app, entry, rawReading, status, verdict, why } from "./validators";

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
    recording: v.optional(v.boolean()), // people here are also asked about a replay on the home page
  }).index("by_code", ["code", "expiresAt"]).index("by_expiry", ["expiresAt"]),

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

  rounds: defineTable({
    roomId: v.id("rooms"),
    number: v.number(),
    state: v.union(v.literal("running"), v.literal("revealed")),
    playerIds: v.array(v.id("players")), // who was there at the start, and so who plays
    goAt: v.number(),
    captureEndsAt: v.number(),
    revealAt: v.optional(v.number()),
    verdict: v.optional(verdict),
    // Each person's yes or no to /rounds, and to a replay. The marks stop either from happening twice.
    publishing: v.optional(v.record(v.id("players"), v.boolean())),
    published: v.optional(v.boolean()),
    recording: v.optional(v.record(v.id("players"), v.boolean())),
    recorded: v.optional(v.boolean()),
    wiped: v.optional(v.boolean()), // its pictures, and what was read from them, are deleted
  }).index("by_room", ["roomId", "number"]).index("by_wiped", ["wiped", "captureEndsAt"]),

  entries: defineTable({
    roundId: v.id("rounds"),
    playerId: v.id("players"),
    attempt: v.number(), // goes up with each new picture, so an older one can't take its place
    status,
    pickedAt: v.optional(v.number()), // nothing was picked by someone who missed the round
    ticket: v.optional(v.string()), // hashed, for sending this attempt's one picture (tickets.ts)
    storageId: v.optional(v.id("_storage")),
    raw: v.optional(rawReading),
    readAt: v.optional(v.number()),
    aiDown: v.optional(v.boolean()), // nothing could be read, so its owner types
    address: v.optional(v.string()), // hashed, for the AI limit; here only until the reading is over
    confirmBy: v.optional(v.number()),
    entry: v.optional(entry),
    lockedAt: v.optional(v.number()), // for a replay; never sent to anyone in the room
    why: v.optional(why),
  })
    .index("by_round_player", ["roundId", "playerId"])
    .index("by_storage", ["storageId"])
    .index("by_ticket", ["ticket"]),

  publicRounds,
  recordings,

  // Hotels to try, seen by hand (samples.ts). `url` and `room` are never sent to a browser in the list.
  samples: defineTable({ name: v.string(), city: v.string(), url: v.string(), room: v.string(), lastSeenAt: v.number() })
    .index("by_url", ["url"]).index("by_last_seen", ["lastSeenAt"]),
  // One screenshot read without a room (demo.ts). Gone an hour after it began.
  demos: defineTable({
    keyHash: v.string(), storageId: v.optional(v.id("_storage")), raw: v.optional(rawReading),
    status: v.union(v.literal("sending"), v.literal("reading"), v.literal("read"), v.literal("not_price"),
      v.literal("unread"), v.literal("down")), // this picture couldn't be read; the AI can't be reached or paid for
    address: v.optional(v.string()), // hashed, for the AI limit; here only until the reading is over
    ticket: v.optional(v.string()), // hashed, as in entries
  }).index("by_storage", ["storageId"]).index("by_ticket", ["ticket"]),

  // A try at a screenshot whose cost isn't counted yet.
  holds: defineTable({
    job: v.string(), run: v.string(), day: v.string(), address: v.optional(v.string()), // hashed
  }).index("by_job", ["job"]),

  // What the AI has cost, one row per UTC day.
  spend: defineTable({ day: v.string(), micros: v.number() }).index("by_day", ["day"]),
});
