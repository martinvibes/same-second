import { describe, expect, test } from "vitest";
import { buildEntry, draft, mismatch, type Edits } from "../../shared/match";
import type { Entry, Field, RawReading, Target } from "../../shared/types";

const ride: Target = {
  kind: "ride", app: "uber", appName: "Uber", pickup: "Lekki Phase 1", dropoff: "Airport", option: "UberX",
};
const hotel: Target = {
  kind: "hotel", app: "booking", appName: "Booking.com", url: "https://example.test/h", hotelName: "Sea View",
  checkIn: "2026-12-28", checkOut: "2026-12-30", guests: 2, option: "Double Room",
};
const who = { playerId: "p1", nickname: "Ada", device: "phone" as const, tzOffsetMin: 60 };

const screen: RawReading = {
  isPriceScreen: true, appName: null, offers: [{ option: "Uber X", priceText: "₦9,800" }],
  hotelName: null, checkIn: null, checkOut: null, guests: null,
  from: "Lekki Phase 1", to: "Airport", taxes: null, clock: "8:14", labels: [],
};
const rideScreen = (over: Partial<RawReading> = {}): RawReading => ({ ...screen, ...over });
const offers = (...list: [string | null, string | null][]) => list.map(([option, priceText]) => ({ option, priceText }));
const hotelScreen = (over: Partial<RawReading> = {}): RawReading => ({
  ...screen, appName: "Booking.com", offers: offers(["Double Room", "₦90,000"]), from: null, to: null,
  hotelName: "Sea View", checkIn: "Mon, 28 Dec", checkOut: "30 Dec 2026", guests: "2 adults", ...over,
});

function build(target: Target, raw: RawReading | null, edits: Edits = {}): Entry {
  const result = buildEntry(target, raw, edits, who);
  if ("problem" in result) throw new Error(result.problem);
  return result;
}
const problem = (target: Target, raw: RawReading | null, edits: Edits = {}) => {
  const result = buildEntry(target, raw, edits, who);
  return "problem" in result ? result.problem : null;
};
const asked = (target: Target, raw: RawReading, field: Field) =>
  draft(target, raw).questions.find(q => q.field === field);
const yes = (field: Field): Edits => ({ answers: { [field]: true } });
const no = (field: Field): Edits => ({ answers: { [field]: false } });

/** A field the screen settles: no question, and no answer can change it. */
function expectSettled(target: Target, raw: RawReading, field: Field, seen: "seen" | "mismatch", detail?: string) {
  expect(asked(target, raw, field)).toBeUndefined();
  for (const edits of [{}, yes(field), no(field)]) {
    const entry = build(target, raw, edits);
    expect(entry.seen[field]).toBe(seen);
    expect(entry.mismatchDetail[field]).toBe(detail);
  }
}

/** A field the owner must answer: nothing until they do, "yes" gives `gives`, "no" is a mismatch. */
function expectQuestioned(target: Target, raw: RawReading, field: Field, gives: "seen" | "word",
  question: { asked: string; onScreen: string | null }, noDetail?: string) {
  expect(asked(target, raw, field)).toEqual({ field, ...question });
  expect(problem(target, raw)).toBe("Please answer every question first.");
  expect(build(target, raw, yes(field)).seen[field]).toBe(gives);
  const refused = build(target, raw, no(field));
  expect(refused.seen[field]).toBe("mismatch");
  expect(refused.mismatchDetail[field]).toBe(noDetail);
}

test("a ride screen that settles everything", () => {
  expect(draft(ride, screen)).toEqual({ priceText: "₦9,800", currency: "NGN", offerIndex: 0, questions: [] });
  expect(build(ride, rideScreen({ appName: "Uber", taxes: "Includes taxes", labels: ["Fares are higher", " "] }))).toEqual({
    ...who, amountMinor: 980000, isRange: false, currency: "NGN", taxes: "included", clock: "8:14",
    typed: false, labels: ["Fares are higher"], seen: { app: "seen", place: "seen", option: "seen", currency: "seen" },
    mismatchDetail: {},
  });
});

test("a hotel screen that settles everything", () => {
  expect(draft(hotel, hotelScreen()).questions).toEqual([]);
  expect(build(hotel, hotelScreen()).seen).toEqual(
    { app: "seen", place: "seen", dates: "seen", guests: "seen", option: "seen", currency: "seen" });
});

describe("app", () => {
  test("seen in an offer's name", () => expectSettled(ride, screen, "app", "seen"));
  test("seen when the shown name is part of the target's", () =>
    expectSettled(hotel, hotelScreen({ appName: "Booking" }), "app", "seen"));
  test("a different app is a mismatch", () => expectSettled(ride,
    rideScreen({ appName: "Bolt", offers: offers(["X", "₦9,800"]) }), "app", "mismatch",
    "Bolt, but the round is for Uber"));
  test("nothing visible is the owner's word", () => expectQuestioned(ride,
    rideScreen({ offers: offers(["X", "₦9,800"]) }), "app", "word", { asked: "Uber", onScreen: null }));
});

describe("place, ride", () => {
  const other = "The owner says this is a different place.";
  const question = "Lekki Phase 1 → Airport";
  test("both texts equal", () => expectSettled(ride, rideScreen({ from: "lekki phase-1" }), "place", "seen"));
  test("worded differently", () => expectQuestioned(ride, rideScreen({ to: "Murtala Muhammed Airport" }), "place", "seen",
    { asked: question, onScreen: "Lekki Phase 1 → Murtala Muhammed Airport" }, other));
  test("one side not visible", () => expectQuestioned(ride, rideScreen({ to: null }), "place", "word",
    { asked: question, onScreen: "Lekki Phase 1 → not shown" }, other));
  test("nothing visible", () => expectQuestioned(ride, rideScreen({ from: null, to: " " }), "place", "word",
    { asked: question, onScreen: null }, other));
});

describe("place, hotel", () => {
  const other = "The owner says this is a different place.";
  test("the same name", () => expectSettled(hotel, hotelScreen({ hotelName: "SEA VIEW" }), "place", "seen"));
  test("a different name asks", () => expectQuestioned(hotel, hotelScreen({ hotelName: "Sea View Lodge" }), "place", "seen",
    { asked: "Sea View", onScreen: "Sea View Lodge" }, other));
  test("no name", () => expectQuestioned(hotel, hotelScreen({ hotelName: null }), "place", "word",
    { asked: "Sea View", onScreen: null }, other));
});

describe("dates", () => {
  const question = "28 Dec 2026 to 30 Dec 2026";
  test("matching dates", () => expectSettled(hotel, hotelScreen({ checkIn: "2026-12-28" }), "dates", "seen"));
  test("a different day", () => expectSettled(hotel, hotelScreen({ checkIn: "29 Dec", checkOut: "30 Dec" }), "dates",
    "mismatch", `29 Dec to 30 Dec, but the round is for ${question}`));
  test("a different year", () => expectSettled(hotel, hotelScreen({ checkOut: "30 Dec 2027" }), "dates",
    "mismatch", `Mon, 28 Dec to 30 Dec 2027, but the round is for ${question}`));
  test("one wrong date is enough", () =>
    expect(build(hotel, hotelScreen({ checkIn: null, checkOut: "31 Dec" })).seen.dates).toBe("mismatch"));
  test("unreadable dates ask", () => expectQuestioned(hotel, hotelScreen({ checkIn: "03/04" }), "dates", "seen",
    { asked: question, onScreen: "03/04 to 30 Dec 2026" }));
  test("one date not shown", () => expectQuestioned(hotel, hotelScreen({ checkOut: null }), "dates", "word",
    { asked: question, onScreen: "Mon, 28 Dec to not shown" }));
  test("no dates", () => expectQuestioned(hotel, hotelScreen({ checkIn: null, checkOut: null }), "dates", "word",
    { asked: question, onScreen: null }));
});

describe("guests", () => {
  test("the same count", () => expectSettled(hotel, hotelScreen({ guests: "1 room · 2 guests" }), "guests", "seen"));
  test("a different count", () => expectSettled(hotel, hotelScreen({ guests: "2 adults · 1 child" }), "guests",
    "mismatch", "3 guests, but the round is for 2 guests"));
  test("unreadable asks", () => expectQuestioned(hotel, hotelScreen({ guests: "Family" }), "guests", "seen",
    { asked: "2 guests", onScreen: "Family" }));
  test("not shown", () => expectQuestioned(hotel, hotelScreen({ guests: null }), "guests", "word",
    { asked: "2 guests", onScreen: null }));
  test("one guest is singular", () => expect(asked({ ...hotel, guests: 1 } as Target,
    hotelScreen({ guests: null }), "guests")?.asked).toBe("1 guest"));
});

describe("option, ride", () => {
  test("the matching offer", () => expectSettled(ride, screen, "option", "seen"));
  test("an offer of another type", () => {
    const raw = rideScreen({ appName: "Uber", offers: offers(["Comfort", "₦12,000"], ["Black", "₦20,000"]) });
    expect(draft(ride, raw)).toEqual({ priceText: null, currency: null, offerIndex: null, questions: [] });
    expect(problem(ride, raw)).toBe("Pick the ride type.");
    const entry = build(ride, raw, { offerIndex: 0 });
    expect(entry.seen.option).toBe("mismatch");
    expect(entry.mismatchDetail.option).toBe("Comfort, but the round is for UberX");
    expect(build(ride, raw, { offerIndex: 0, answers: { option: true } }).seen.option).toBe("mismatch");
  });
  test("an offer with no name", () => expectQuestioned(ride,
    rideScreen({ appName: "Uber", offers: offers([null, "₦9,800"]) }), "option", "word",
    { asked: "UberX", onScreen: null }));
});

describe("option, hotel", () => {
  test("the matching room", () => expectSettled(hotel, hotelScreen(), "option", "seen"));
  test("a room worded differently", () => expectQuestioned(hotel,
    hotelScreen({ offers: offers(["Standard Double", "₦90,000"]) }), "option", "seen",
    { asked: "Double Room", onScreen: "Standard Double" }));
  test("a room with no name", () => expectQuestioned(hotel, hotelScreen({ offers: offers(["", "₦90,000"]) }), "option",
    "word", { asked: "Double Room", onScreen: null }));
  test("the question for a picked room", () => {
    const raw = hotelScreen({ offers: offers(["Twin", "₦80,000"], ["Queen", "₦90,000"]) });
    expect(draft(hotel, raw).offerIndex).toBeNull();
    expect(problem(hotel, raw)).toBe("Pick the room.");
    expect(draft(hotel, raw, 1)).toMatchObject(
      { offerIndex: 1, priceText: "₦90,000", questions: [{ field: "option", asked: "Double Room", onScreen: "Queen" }] });
    expect(problem(hotel, raw, { offerIndex: 1 })).toBe("Please answer every question first.");
  });
});

describe("currency", () => {
  const dollars = rideScreen({ offers: offers(["UberX", "$24.90"]) });
  test("a certain mark", () => expectSettled(ride, screen, "currency", "seen"));
  test("a dollar sign asks", () => {
    expect(draft(ride, dollars)).toMatchObject(
      { currency: "USD", questions: [{ field: "currency", asked: "US dollars?", onScreen: "$24.90" }] });
    expect(problem(ride, dollars)).toBe("Please answer every question first.");
    expect(build(ride, dollars, yes("currency"))).toMatchObject({ currency: "USD", seen: { currency: "seen" } });
  });
  test("a yen sign asks", () =>
    expect(asked(ride, rideScreen({ offers: offers(["UberX", "¥900"]) }), "currency")?.asked).toBe("Japanese yen?"));
  test("no to the question needs a currency", () => {
    expect(problem(ride, dollars, no("currency"))).toBe("Which currency is this price in?");
    expect(build(ride, dollars, { ...no("currency"), currency: "CAD" }))
      .toMatchObject({ currency: "CAD", amountMinor: 2490, seen: { currency: "word" } });
  });
  test("agreeing and naming the same currency is still seen", () =>
    expect(build(ride, dollars, { ...yes("currency"), currency: "USD" }).seen.currency).toBe("seen"));
  test("a price with no currency", () => {
    const bare = rideScreen({ offers: offers(["UberX", "1200"]) });
    expect(draft(ride, bare)).toMatchObject({ currency: null, questions: [] });
    expect(problem(ride, bare)).toBe("Which currency is this price in?");
    expect(build(ride, bare, { currency: "JPY" }))
      .toMatchObject({ currency: "JPY", amountMinor: 1200, typed: false, seen: { currency: "word" } });
  });
  test("a code the owner typed is their word", () =>
    expect(build(ride, dollars, { priceText: "CA$24.90" }))
      .toMatchObject({ currency: "CAD", typed: true, seen: { currency: "word" } }));
  test.each(["₦9,800", "1200"])("typing a dollar price over %s asks for the currency by name", priceText => {
    const raw = rideScreen({ offers: offers(["UberX", priceText]) });
    for (const answered of [{}, yes("currency")]) {
      expect(problem(ride, raw, { priceText: "$30", ...answered })).toBe("Which currency is this price in?");
    }
    expect(build(ride, raw, { priceText: "$30", currency: "USD" }))
      .toMatchObject({ currency: "USD", seen: { currency: "word" } });
  });
  test("a typed dollar price is covered by the screen's own dollar question", () => {
    expect(problem(ride, dollars, { priceText: "$30" })).toBe("Please answer every question first.");
    expect(build(ride, dollars, { priceText: "$30", ...yes("currency") }))
      .toMatchObject({ currency: "USD", typed: true, seen: { currency: "seen" } });
  });
  test("but not by a question about another sign", () =>
    expect(problem(ride, dollars, { priceText: "¥900", ...yes("currency") })).toBe("Which currency is this price in?"));
});

describe("choosing the offer", () => {
  test("picks the one whose name matches", () => {
    const raw = rideScreen({ offers: offers(["Comfort", "₦12,000"], ["Uber X", "₦9,800"]) });
    expect(draft(ride, raw)).toMatchObject({ offerIndex: 1, priceText: "₦9,800", questions: [] });
  });
  test("two matches pick nothing", () =>
    expect(draft(ride, rideScreen({ offers: offers(["UberX", "₦1,000"], ["X", "₦2,000"]) })).offerIndex).toBeNull());
  test("a lone ride offer of another type isn't picked", () =>
    expect(draft(ride, rideScreen({ offers: offers(["Comfort", "₦12,000"]) })).offerIndex).toBeNull());
  test("the owner's choice wins", () =>
    expect(build(ride, rideScreen({ offers: offers(["UberX", "₦1,000"], ["Black", "₦2,000"]) }),
      { offerIndex: 1 }).amountMinor).toBe(200000));
  test.each([-1, 1, 0.5])("choice %s is out of range", offerIndex => {
    expect(problem(ride, screen, { offerIndex })).toBe("Pick the ride type.");
    expect(problem(hotel, hotelScreen(), { offerIndex })).toBe("Pick the room.");
  });
});

describe("price", () => {
  test("unreadable text is shown so it can be fixed", () => {
    const raw = rideScreen({ offers: offers(["UberX", "₦9,8OO"]) });
    expect(draft(ride, raw)).toMatchObject({ priceText: "₦9,8OO", currency: null });
    expect(problem(ride, raw)).toBe("That doesn't look like a price.");
  });
  test("no price", () =>
    expect(problem(ride, rideScreen({ offers: offers(["UberX", null]) }))).toBe("That doesn't look like a price."));
  test("typed text that isn't a price", () =>
    expect(problem(ride, screen, { priceText: "abc" })).toBe("That doesn't look like a price."));
  test("a changed price is typed", () =>
    expect(build(ride, screen, { priceText: "₦9,900" })).toMatchObject({ amountMinor: 990000, typed: true }));
  test("the same price with spaces isn't typed", () =>
    expect(build(ride, screen, { priceText: " ₦9,800 " }).typed).toBe(false));
  test("a range stays a range", () =>
    expect(build(ride, rideScreen({ offers: offers(["UberX", "₦9,000 - ₦11,000"]) })).isRange).toBe(true));
  test.each([["USD", "₦9,800"], ["NGN", "$24.90"]])("%s contradicts %s", (currency, priceText) =>
    expect(problem(ride, screen, { priceText, currency })).toBe("That price and currency don't match."));
  test("something that isn't a currency", () =>
    expect(problem(ride, screen, { currency: "naira" })).toBe("Which currency is this price in?"));
});

test("problems come in order", () => {
  const raw = rideScreen({ from: null, offers: offers(["Black", "x"], ["Comfort", "y"]) });
  expect(problem(ride, raw)).toBe("Pick the ride type.");
  expect(problem(ride, raw, { offerIndex: 0 })).toBe("That doesn't look like a price.");
  expect(problem(ride, raw, { offerIndex: 0, priceText: "900" })).toBe("Which currency is this price in?");
  expect(problem(ride, raw, { offerIndex: 0, priceText: "900", currency: "NGN" }))
    .toBe("Please answer every question first.");
});

test("the clock is kept only if it can be read", () => {
  expect(build(ride, rideScreen({ clock: "8:14 PM" })).clock).toBe("8:14 PM");
  expect(build(ride, rideScreen({ clock: "soon" })).clock).toBeNull();
  expect(build(ride, rideScreen({ clock: null })).clock).toBeNull();
});

describe("no usable reading", () => {
  const typed: Edits = { priceText: "9800", option: "Uber X", currency: "NGN" };
  test.each([
    ["no reading", null], ["not a price screen", rideScreen({ isPriceScreen: false })],
    ["no offers", rideScreen({ offers: [] })],
  ])("%s", (_, raw) => {
    expect(draft(ride, raw)).toEqual({ priceText: null, currency: null, offerIndex: null, questions: [] });
    expect(build(ride, raw, typed)).toEqual({
      ...who, amountMinor: 980000, isRange: false, currency: "NGN", taxes: "not_shown", clock: null, typed: true,
      labels: [], seen: { app: "word", place: "word", option: "word", currency: "word" }, mismatchDetail: {},
    });
  });

  test("a hotel has every field on the owner's word", () =>
    expect(build(hotel, null, { ...typed, option: "double room" }).seen).toEqual(
      { app: "word", place: "word", dates: "word", guests: "word", option: "word", currency: "word" }));

  test("another option is a mismatch", () => {
    const entry = build(ride, null, { ...typed, option: "Comfort" });
    expect(entry.seen.option).toBe("mismatch");
    expect(entry.mismatchDetail.option).toBe("Comfort, but the round is for UberX");
  });

  test("and is known to be one before it's sent", () => {
    expect(mismatch(ride, null, { option: " Comfort " })).toEqual({ detail: "Comfort, but the round is for UberX" });
    for (const option of [undefined, "", " ", "UberX", "uber x", "X"]) expect(mismatch(ride, null, { option })).toBeNull();
  });

  test("everything has to be typed, and what's missing is said in the order of the form", () => {
    expect(problem(ride, null)).toBe("That doesn't look like a price.");
    expect(problem(ride, null, { priceText: "9800" })).toBe("Which currency is this price in?");
    expect(problem(ride, null, { priceText: "$9" })).toBe("Which currency is this price in?");
    expect(problem(ride, null, { priceText: "₦9,800" })).toBe("Pick the ride type.");
    expect(problem(hotel, null, { priceText: "₦9,800" })).toBe("Pick the room.");
    expect(problem(ride, null, { ...typed, priceText: "₦9", currency: "USD" }))
      .toBe("That price and currency don't match.");
  });

  test("a certain mark in the typed price names the currency", () =>
    expect(build(ride, null, { option: "UberX", priceText: "₦9,800" }))
      .toMatchObject({ currency: "NGN", seen: { currency: "word" } }));
});
