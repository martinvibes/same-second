// The stored shapes of what shared/types.ts describes. The check at the end fails to compile if they drift.
import { v, type Infer, type Validator } from "convex/values";
import type { Edits } from "../shared/match";
import type { Absent, Entry, RawReading, Verdict } from "../shared/types";

export const app = v.union(v.literal("uber"), v.literal("bolt"), v.literal("booking"), v.literal("other"));

const field = v.union(
  v.literal("app"), v.literal("place"), v.literal("dates"),
  v.literal("guests"), v.literal("option"), v.literal("currency"),
);
const perField = <V extends Validator<unknown, "required", string>>(value: V) => {
  const maybe = v.optional(value);
  return v.object({ app: maybe, place: maybe, dates: maybe, guests: maybe, option: maybe, currency: maybe });
};
const seen = v.union(v.literal("seen"), v.literal("word"), v.literal("mismatch"));
const text = v.union(v.string(), v.null());

export const status = v.union(
  v.literal("sending"), v.literal("reading"), v.literal("check"),
  v.literal("retake"), v.literal("locked"), v.literal("out"),
);
export const why = v.union(v.literal("missing"), v.literal("late"), v.literal("unreadable"), v.literal("unconfirmed"));

export const entry = v.object({
  playerId: v.string(), nickname: v.string(), device: v.union(v.literal("phone"), v.literal("laptop")),
  amountMinor: v.number(), isRange: v.boolean(), currency: v.string(),
  taxes: v.union(v.literal("included"), v.literal("excluded"), v.literal("not_shown")),
  clock: text, tzOffsetMin: v.number(), typed: v.boolean(), labels: v.array(v.string()),
  seen: perField(seen), mismatchDetail: perField(v.string()),
});

export const rawReading = v.object({
  isPriceScreen: v.boolean(), appName: text,
  offers: v.array(v.object({ option: text, priceText: text })),
  hotelName: text, checkIn: text, checkOut: text, guests: text,
  from: text, to: text, taxes: text, clock: text, labels: v.array(v.string()),
});

export const verdict = v.object({
  kind: v.union(v.literal("different"), v.literal("same"), v.literal("cant_compare"), v.literal("not_enough")),
  compared: v.array(v.string()),
  excluded: v.array(v.object({
    playerId: v.string(), detail: v.string(),
    reason: v.union(field, v.literal("basis"), v.literal("moment"), v.literal("range")),
  })),
  absent: v.array(v.object({ playerId: v.string(), nickname: v.string(), why })),
  lowIds: v.array(v.string()), highIds: v.array(v.string()),
  currency: text, gapMinor: v.number(), gapPct: v.number(),
  onTheirWord: v.array(field), basisUnknown: v.boolean(),
  clockRange: v.union(v.array(v.string()), v.null()), // Convex has no pair type
  publishable: v.boolean(),
});

// What the owner settles when confirming or typing.
export const edits = v.object({
  priceText: v.optional(v.string()), currency: v.optional(v.string()), offerIndex: v.optional(v.number()),
  option: v.optional(v.string()), answers: v.optional(perField(v.boolean())),
});

// Both ways round, with optional keys filled in too, so a field missing on either side is caught.
type Full<T> = T extends object ? { [K in keyof Required<T>]: Full<Required<T>[K]> } : T;
type Both<A, B> = [A, Full<A>] extends [B, Full<B>] ? [B, Full<B>] extends [A, Full<A>] ? true : false : false;
type StoredVerdict = Omit<Verdict, "clockRange"> & { clockRange: string[] | null };
const matches: [
  Both<Infer<typeof entry>, Entry>, Both<Infer<typeof rawReading>, RawReading>,
  Both<Infer<typeof verdict>, StoredVerdict>, Both<Infer<typeof why>, Absent["why"]>, Both<Infer<typeof edits>, Edits>,
] = [true, true, true, true, true];
void matches;
