// Made-up people and prices for the tests of the reveal. The verdict always comes from the real rules.
import { judge } from "../convex/verdict";
import type { Absent, Entry, Target } from "../shared/types";

export const GO = Date.UTC(2026, 11, 28, 7, 14, 50); // 8:14 in Lagos

export const ride: Target = {
  kind: "ride", app: "uber", appName: "Uber", pickup: "Lekki Phase 1", dropoff: "Airport", option: "UberX",
};
export const hotel: Target = {
  kind: "hotel", app: "booking", appName: "Booking.com", url: "https://example.test/h", hotelName: "Sea View",
  checkIn: "2026-12-28", checkOut: "2026-12-30", guests: 2, option: "Double Room",
};

/** A locked price, seen in full on the screen. The nickname doubles as the player's id. */
export const price = (nickname: string, amountMinor: number, over: Partial<Entry> = {}): Entry => ({
  playerId: nickname, nickname, device: "phone", amountMinor, isRange: false, currency: "NGN", taxes: "included",
  clock: "8:14", tzOffsetMin: 60, typed: false, labels: [],
  seen: { app: "seen", place: "seen", option: "seen", currency: "seen" }, mismatchDetail: {}, ...over,
});

export const gone = (nickname: string, why: Absent["why"]): Absent => ({ playerId: nickname, nickname, why });

export const resultOf = (prices: Entry[], absent: Absent[] = []) => ({ verdict: judge(prices, absent, GO), prices });
