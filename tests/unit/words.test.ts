import { describe, expect, test } from "vitest";
import { buildEntry, draft } from "../../shared/match";
import type { Absent, Entry, Field, RawReading, Reason, Target } from "../../shared/types";
import {
  arrivals, aside, asked, checks, difference, headline as sentences, labelsLeft, leftOut, lockedIn, pastRound, questionWords, shareText,
  splitWords, waitingFor,
} from "../../src/room/words";
import { GO, gone, hotel, price, resultOf, ride } from "../madeUp";

const tobi = price("Tobi", 980000);
const ada = price("Ada", 1120000);
const kemi = price("Kemi", 1240000);
const three = resultOf([tobi, ada, kemi]);
const headline = (...of: Parameters<typeof sentences>) => sentences(...of).join(" ");
const otherRide = { seen: { option: "mismatch" as const }, mismatchDetail: { option: "Comfort, but the round is for UberX" } };

describe("the headline", () => {
  test("names the phone to book on, and what the person looking saves", () => {
    expect(headline(three, "Kemi")).toBe("Book on Tobi’s phone. You save ₦2,600.");
    expect(headline(three, "Ada")).toBe("Book on Tobi’s phone. You save ₦1,400.");
  });
  test("someone whose own price wasn’t compared isn’t told that they save", () => {
    const sentences = "Book on Tobi’s phone. It’s ₦2,600 less than the highest.";
    expect(headline(three, "joined late")).toBe(sentences);
    expect(headline(resultOf([tobi, ada, kemi], [gone("Femi", "missing")]), "Femi")).toBe(sentences);
    expect(headline(resultOf([tobi, ada, kemi, price("Femi", 1500000, otherRide)]), "Femi")).toBe(sentences);
  });
  test("a laptop is called a laptop", () =>
    expect(headline(resultOf([price("Tobi", 1, { device: "laptop" }), price("Ada", 200)]), "Ada"))
      .toMatch(/^Book on Tobi’s laptop\. /));
  test("the person looking has the lowest", () => {
    expect(headline(three, "Tobi")).toBe("Book on your phone. You save ₦2,600.");
    expect(headline(resultOf([tobi, price("Ada", 980000, { device: "laptop" }), kemi]), "Ada"))
      .toBe("Book on your laptop. You save ₦2,600.");
  });

  const low = (...names: string[]) => names.map(name => price(name, 980000));
  test.each([
    [low("Tobi", "Ada"), "Book on Tobi’s or Ada’s phone."],
    [low("Tobi", "Ada", "Femi"), "Book on Tobi’s, Ada’s or Femi’s phone."],
    [low("Tobi", "Ada", "Femi", "Bola"), "Book on Tobi’s, Ada’s or 2 other phones."],
    [[tobi, price("Ada", 980000, { device: "laptop" })], "Book on Tobi’s phone or Ada’s laptop."],
    [[...low("Tobi", "Ada", "Femi"), price("Bola", 980000, { device: "laptop" })],
      "Book on Tobi’s phone, Ada’s phone or 2 others."],
  ])("a shared lowest price", (lowest: Entry[], start) =>
    expect(headline(resultOf([...lowest, kemi]), "Kemi")).toBe(`${start} You save ₦2,600.`));

  test("names ending in s, and long ones, are written in full", () => {
    expect(headline(resultOf([price("James", 100), kemi]), "Kemi")).toMatch(/^Book on James’s phone\./);
    expect(headline(resultOf([price("Oluwadamilola-Grace", 100), kemi]), "Kemi"))
      .toMatch(/^Book on Oluwadamilola-Grace’s phone\./);
  });

  test("the same price", () => {
    expect(headline(resultOf([tobi, price("Ada", 980000)]), "Ada")).toBe("Everyone got the same price.");
  });
  test("doesn’t say everyone when somebody was left out", () => {
    const prices = [tobi, price("Ada", 980000)];
    const sentence = "The 2 prices we compared are the same.";
    expect(headline(resultOf([...prices, price("Kemi", 990000, otherRide)]), "Ada")).toBe(sentence);
    expect(headline(resultOf(prices, [gone("Kemi", "late")]), "Ada")).toBe(sentence);
  });
  test("nothing to compare", () => {
    expect(headline(resultOf([tobi, price("Ada", 990000, otherRide)]), "Ada")).toBe("We can’t compare these.");
    expect(headline(resultOf([tobi], [gone("Ada", "missing")]), "Ada")).toBe("Not enough prices to compare.");
    expect(headline(resultOf([]), "Ada")).toBe("Not enough prices to compare.");
  });
});

describe("on a card", () => {
  test("how much more, in money and whole percent", () => {
    expect(difference(kemi, three)).toBe("₦2,600 more, 27%");
    expect(difference(ada, three)).toBe("₦1,400 more, 14%");
    expect(difference(tobi, three)).toBeNull();
  });
  test("dollars with cents", () => {
    const [a, b] = [price("A", 123456, { currency: "USD" }), price("B", 123466, { currency: "USD" })];
    expect(difference(b, resultOf([a, b]))).toBe("US$0.10 more, under 1%");
  });
  test("the percent is rounded once", () => { // 27.46%, which is 27.5% to one decimal
    const [a, b] = [price("A", 10000), price("B", 12746)];
    expect(difference(b, resultOf([a, b]))).toBe("₦27.46 more, 27%");
  });
  test("the same price says nothing more", () => {
    const same = resultOf([tobi, price("Ada", 980000)]);
    expect(same.prices.map(p => difference(p, same))).toEqual([null, null]);
  });
  test("a price that was left out says so, unless they all were", () => {
    const out = price("Femi", 1500000, otherRide);
    expect(difference(out, resultOf([tobi, ada, out]))).toBe("not compared");
    expect(difference(out, resultOf([tobi, out]))).toBeNull();
  });
  test("where the price came from", () => {
    expect(aside(price("A", 1))).toBe("phone");
    expect(aside(price("A", 1, { device: "laptop" }))).toBe("laptop");
    expect(aside(price("A", 1, { labels: ["Mobile-only price"] }))).toBe("Mobile-only price");
    expect(aside(price("A", 1, { typed: true, labels: ["Mobile-only price"] }))).toBe("typed by hand");
    expect(aside(price("A", 1, { isRange: true }))).toBe("start of a range");
  });
  test("labels too long or too many for a card are kept for below it", () => {
    const long = "Fares are higher than usual right now";
    expect(aside(price("A", 1, { labels: [long] }))).toBe("phone");
    expect(labelsLeft(price("A", 1, { labels: [long] }))).toEqual([long]);
    expect(labelsLeft(price("A", 1, { labels: ["Mobile-only price"] }))).toEqual([]);
    expect(labelsLeft(price("A", 1, { labels: ["Genius", "10% off"] }))).toEqual(["10% off"]);
    expect(labelsLeft(price("A", 1, { typed: true, labels: ["Genius"] }))).toEqual(["Genius"]);
  });
});

describe("who was left out", () => {
  const cant = (entry: Entry, meId = "") => leftOut(resultOf([tobi, entry]), meId);

  test.each<[Reason, Partial<Entry>, string]>([
    ["app", { seen: { app: "mismatch" }, mismatchDetail: { app: "Bolt, but the round is for Uber" } },
      "Ada: Bolt, but the round is for Uber."],
    ["place", { seen: { place: "mismatch" }, mismatchDetail: { place: "The owner says this is a different place." } },
      "Ada said this is a different place."],
    ["dates", { seen: { dates: "mismatch" } }, "Ada: These are different dates."],
    ["guests", { seen: { guests: "mismatch" } }, "Ada: This is for a different number of guests."],
    ["option", otherRide, "Ada: Comfort, but the round is for UberX."],
    ["range", { isRange: true }, "Ada: This is a price range, not one price."],
    ["moment", { clock: "8:40" }, "Ada: The clock on this screen says 8:40, too far from the start."],
  ])("%s", (reason, over, sentence) => {
    const result = resultOf([tobi, price("Ada", 990000, over)]);
    expect(result.verdict.excluded.map(e => e.reason)).toEqual([reason]);
    expect(leftOut(result, "")).toEqual([sentence]);
  });
  test("currency and taxes, beside prices that could be compared", () => {
    const rest = [tobi, ada];
    expect(leftOut(resultOf([...rest, price("Kemi", 900, { currency: "USD" })]), ""))
      .toEqual(["Kemi: This price is in USD, the others are in NGN."]);
    expect(leftOut(resultOf([...rest, price("Kemi", 900, { taxes: "excluded" })]), ""))
      .toEqual(["Kemi: This price leaves out taxes, the others include them."]);
  });
  const [tobis, adas] = [price("Tobi", 1, otherRide), price("Ada", 2, otherRide)];
  const dollars = (name: string) => price(name, 2490, { currency: "USD" });
  test.each<[string, Entry[], string]>([
    ["taxes", [tobi, ada, price("Bola", 3), price("Kemi", 4, { taxes: "excluded" }), price("Femi", 5, { taxes: "excluded" })],
      "Kemi: This price leaves out taxes, the others include them. Same for Femi."],
    ["currency", [tobi, ada, price("Bola", 3), price("Uche", 4), dollars("Kemi"), dollars("Femi"), dollars("Zed")],
      "Kemi: This price is in USD, the others are in NGN. Same for Femi and Zed."],
    ["ranges", [tobi, ada, price("Kemi", 4, { isRange: true }), price("Femi", 5, { isRange: true })],
      "Kemi: This is a price range, not one price. Same for Femi."],
    ["nobody’s was right", [tobis, adas], "Tobi: Comfort, but the round is for UberX. Same for Ada."],
  ])("a reason written about one price is right for more than one: %s", (_, prices, sentence) =>
    expect(leftOut(resultOf(prices), "")).toEqual([sentence]));
  test("and yours comes first", () =>
    expect(leftOut(resultOf([tobis, adas]), "Ada")).toEqual(["Yours: Comfort, but the round is for UberX. Same for Tobi."]));

  test("one reason for everyone is said once, with no names", () => {
    expect(cant(dollars("Ada"))).toEqual(["The prices are in different currencies."]);
    expect(cant(price("Ada", 2490, { taxes: "excluded" }))).toEqual(["Some prices include taxes and some don’t."]);
    expect(leftOut(resultOf([tobi, dollars("Ada"), price("Kemi", 3, otherRide)]), ""))
      .toEqual(["The prices are in different currencies.", "Kemi: Comfort, but the round is for UberX."]);
  });

  test("what the server writes when an owner says no is said as theirs", () => {
    const screen: RawReading = {
      isPriceScreen: true, appName: "Uber", offers: [{ option: "UberX", priceText: "₦9,900" }], hotelName: null,
      checkIn: null, checkOut: null, guests: null, from: "Lekki Phase 1", to: "Ikeja", taxes: null, clock: "8:14", labels: [],
    };
    const elsewhere = (name: string) => buildEntry(ride, screen, { answers: { place: false } }, price(name, 1)) as Entry;
    expect(cant(elsewhere("Ada"))).toEqual(["Ada said this is a different place."]);
    expect(leftOut(resultOf([elsewhere("Tobi"), elsewhere("Ada")]), "Ada"))
      .toEqual(["You and Tobi said this is a different place."]);
  });

  test.each<[Absent["why"], string, string]>([
    ["missing", "Ada didn’t send a price.", "You didn’t send a price."],
    ["late", "Ada sent a screenshot too late.", "You sent a screenshot too late."],
    ["unreadable", "Ada sent a screenshot we couldn’t read.", "You sent a screenshot we couldn’t read."],
    ["unconfirmed", "Ada didn’t confirm in time.", "You didn’t confirm in time."],
  ])("%s", (why, theirs, mine) => {
    const result = resultOf([tobi], [gone("Ada", why)]);
    expect(leftOut(result, "Tobi")).toEqual([theirs]);
    expect(leftOut(result, "Ada")).toEqual([mine]);
  });

  test("people with the same reason share a line, the person looking first", () => {
    const result = resultOf([tobi, ada],
      [gone("Kemi", "missing"), gone("Femi", "missing"), gone("Bola", "late"), gone("Zed", "missing")]);
    expect(leftOut(result, "Femi"))
      .toEqual(["You, Kemi and Zed didn’t send a price.", "Bola sent a screenshot too late."]);
  });
  test("your own price is yours", () =>
    expect(cant(price("Ada", 990000, otherRide), "Ada")).toEqual(["Yours: Comfort, but the round is for UberX."]));
  test("nobody left out", () => expect(leftOut(three, "")).toEqual([]));
});

describe("what was compared", () => {
  const rows = (over: Partial<Entry> = {}, target: Target = ride) =>
    checks(target, resultOf([price("Tobi", 1, over), price("Ada", 2, over)]));

  test("a ride seen in full", () => expect(rows()).toEqual([
    { same: "Same route", detail: "Lekki Phase 1 to Airport", sure: true },
    { same: "Same ride type", detail: "UberX", sure: true },
    { same: "Same moment", detail: "The clocks say 8:14.", sure: true },
  ]));
  test("a hotel seen in full", () => expect(rows({}, hotel).map(r => [r.same, r.detail])).toEqual([
    ["Same hotel", "Sea View"], ["Same dates", "28 Dec 2026 to 30 Dec 2026"], ["Same guests", "2 guests"],
    ["Same room", "Double Room"], ["Same moment", "The clocks say 8:14."],
  ]));
  test("one guest", () => expect(checks({ ...hotel, guests: 1 } as Target, three)[2]!.detail).toBe("1 guest"));
  test("what is only on their word says so", () => expect(rows({
    seen: { app: "word", place: "word", option: "word", currency: "word" }, clock: null,
  })).toEqual([
    { same: "Same app, on their word", detail: "Uber", sure: false },
    { same: "Same route, on their word", detail: "Lekki Phase 1 to Airport", sure: false },
    { same: "Same ride type, on their word", detail: "UberX", sure: false },
    { same: "Same currency, on their word", detail: "NGN", sure: false },
    { same: "Same moment", detail: "No clocks to read, so we went by when the prices arrived.", sure: false },
  ]));
  const moment = (...prices: Entry[]) => checks(ride, resultOf(prices)).find(row => row.same === "Same moment");
  const clockless = (name: string) => price(name, 1, { clock: null });
  test("two clocks", () =>
    expect(moment(tobi, price("Ada", 1, { clock: "8:15" }))!.detail).toBe("The clocks say 8:14 to 8:15."));
  test("the moment is only sure when every price compared came with a clock", () => {
    const mixed = "Clocks we could read: 8:14. For the rest, we went by when the price arrived.";
    expect(moment(tobi, clockless("Ada"), clockless("Kemi"))).toEqual({ same: "Same moment", detail: mixed, sure: false });
    expect(moment(tobi, ada, clockless("Kemi"))).toEqual({ same: "Same moment", detail: mixed, sure: false });
  });
  test("a price that wasn’t compared doesn’t need one", () =>
    expect(moment(tobi, ada, price("Kemi", 1, { ...otherRide, clock: null }))!.sure).toBe(true));
  describe("with every price typed, there's nothing we saw", () => {
    const word = (nickname: string, over: Partial<Entry> = {}) => price(nickname, 980000, {
      typed: true, clock: null, seen: { app: "word", place: "word", option: "word", currency: "word" }, ...over });
    const said = (prices: Entry[], target: Target = ride) => checks(target, resultOf(prices)).map(r => [r.same, r.detail, r.sure]);
    const moment = ["Same moment", "No clocks to read, so we went by when the prices arrived.", false];

    test("so one sentence takes the place of the rows on their word", () => {
      expect(said([word("Tobi"), word("Ada")])).toEqual(
        [["Both prices were typed, so we took your word for the rest.", "", false], moment]);
      expect(said([word("Tobi"), word("Ada"), word("Kemi"), word("Femi")])[0]![0])
        .toBe("All 4 prices were typed, so we took your word for the rest.");
    });
    test("not when one was read, or when a screen settled something", () => {
      const rows = (prices: Entry[]) => said(prices).map(([same]) => same);
      expect(rows([word("Tobi"), word("Ada", { typed: false })])).toContain("Same route, on their word");
      const seen = { app: "word", place: "seen", option: "word", currency: "word" } as const;
      expect(rows([word("Tobi", { seen }), word("Ada", { seen })])).toEqual(
        expect.arrayContaining(["Same route", "Same ride type, on their word"]));
    });
    test("a typed price that isn't compared changes nothing", () => {
      expect(said([word("Tobi"), word("Ada"), price("Femi", 1, otherRide)])[0]![0]).toMatch(/^Both prices were typed/);
    });
  });
  test("taxes nobody can be sure of", () => expect(rows({ taxes: "not_shown" }).at(-1)).toEqual(
    { same: "Taxes may differ", detail: "Not every screen says if they’re included.", sure: false }));
});

test("what the room looks up", () => {
  expect(asked(ride)).toBe("UberX from Lekki Phase 1 to Airport");
  expect(asked({ ...ride, option: "Comfort" })).toBe("Uber Comfort from Lekki Phase 1 to Airport");
  expect(asked(hotel)).toBe("Double Room at Sea View");
});

test("before the flip", () => {
  expect(lockedIn(3)).toBe("Every price is locked in.");
  expect(lockedIn(0)).toBe("Time’s up.");
});

test("splitting", () => {
  expect(splitWords(3, "₦3,267", "₦3,266", "Tobi")).toEqual(
    ["3 riders, so each person sends Tobi ₦3,267.", "Tobi pays the rest, ₦3,266."]);
  expect(splitWords(3, "₦3,267", "₦3,266", null)).toEqual(
    ["3 riders, so each person sends whoever books ₦3,267.", "Whoever books pays the rest, ₦3,266."]);
  expect(splitWords(3, "₦3,267", "₦3,266", "you")).toEqual(
    ["3 riders, so each person sends you ₦3,267.", "You pay the rest, ₦3,266."]);
  expect(splitWords(2, "₦4,900", "₦4,900", "Tobi")).toEqual(["2 riders, so the other person sends Tobi ₦4,900."]);
});

test("earlier rounds, one short line each", () => {
  const line = (kind: "different" | "same" | "cant_compare" | "not_enough", gapPct = 0) =>
    pastRound({ number: 2, kind, gapPct });
  expect(line("different", 26.5)).toBe("Round 2: 26.5% apart");
  expect(line("different", 0)).toBe("Round 2: under 0.1% apart");
  expect(line("same")).toBe("Round 2: same price");
  expect(line("cant_compare")).toBe("Round 2: couldn’t compare");
  expect(line("not_enough")).toBe("Round 2: not enough prices");
});

describe("the shared line", () => {
  const when = new Date(GO).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
  test("has the prices, the app and the time", () => {
    expect(shareText(ride, three, GO))
      .toBe(`Same ride on Uber: ₦9,800, ₦11,200 and ₦12,400. ${when}.`);
    expect(shareText(hotel, resultOf([tobi, price("Ada", 980000)]), GO))
      .toBe(`Same room on Booking.com: ₦9,800 for both. ${when}.`);
  });
  test("only calls it the same when every screen showed it", () => {
    const start = (target: Target, field: Field) => {
      const onWord = price("Ada", 1240000, { seen: { ...tobi.seen, [field]: "word" } });
      return shareText(target, resultOf([tobi, onWord]), GO).split(":")[0];
    };
    for (const field of ["app", "place", "option"] as const) expect(start(ride, field)).toBe("Our prices on Uber");
    for (const field of ["dates", "guests"] as const) expect(start(hotel, field)).toBe("Our prices on Booking.com");
    expect(start(ride, "currency")).toBe("Same ride on Uber");
  });
  test("a price more than two people got", () =>
    expect(shareText(ride, resultOf([tobi, price("Ada", 980000), price("Femi", 980000)]), GO))
      .toContain(": ₦9,800 for all 3."));
  test("has only compared prices, lowest first, each once", () => {
    const result = resultOf([kemi, tobi, price("Ada", 980000), price("Femi", 500, otherRide)]);
    expect(shareText(ride, result, GO)).toContain(": ₦9,800 and ₦12,400.");
  });
  test("has no names and no addresses", () => {
    for (const secret of ["Tobi", "Ada", "Kemi", "Lekki", "Airport"]) {
      expect(shareText(ride, three, GO)).not.toContain(secret);
    }
  });
});

test("who came after the round had started", () => {
  expect(arrivals([])).toBeNull();
  expect(arrivals(["Ada"])).toBe("Ada is in the next round.");
  expect(arrivals(["Ada", "Ben"])).toBe("Ada and Ben are in the next round.");
});

describe("one person's two devices", () => {
  const own = { Tobi: "your phone", Kemi: "your laptop" };
  const pair = (over: Partial<Entry> = {}) => resultOf([tobi, price("Kemi", 1240000, { device: "laptop", ...over })]);

  test("the headline names the device, not a person", () => {
    expect(sentences(pair(), "Kemi", own)).toEqual(["Book on your phone.", "You save ₦2,600."]);
    expect(sentences(pair(), "Tobi", own)[0]).toBe("Book on your phone.");
    expect(sentences(pair(), "Kemi", { Tobi: "your other laptop", Kemi: "your laptop" })[0]).toBe("Book on your other laptop.");
  });
  test("so do the reasons", () => {
    expect(leftOut(pair(otherRide), "Kemi", own)).toEqual(["Your laptop: Comfort, but the round is for UberX."]);
    expect(leftOut(resultOf([tobi], [gone("Kemi", "missing")]), "Kemi", own)).toEqual(["Your laptop didn’t send a price."]);
    expect(leftOut(resultOf([], [gone("Tobi", "missing"), gone("Kemi", "missing")]), "Kemi", own))
      .toEqual(["Your phone and your laptop didn’t send a price."]);
    const elsewhere = { seen: { place: "mismatch" as const }, mismatchDetail: { place: "The owner says this is a different place." } };
    expect(leftOut(pair(elsewhere), "Tobi", own)).toEqual(["You said this is a different place."]);
  });
  test("the shared line names nobody in any case", () => {
    expect(shareText(ride, pair(), GO)).toMatch(/^Same ride on Uber: ₦9,800 and ₦12,400\. /);
  });
});

test("who runs it again", () => {
  expect(waitingFor("Tobi")).toBe("Waiting for Tobi to run it again.");
  expect(waitingFor(undefined)).toBe("Waiting for the host to run it again.");
});


describe("questions", () => {
  const raw: RawReading = {
    isPriceScreen: true, appName: null, offers: [{ option: null, priceText: "$24.90" }], hotelName: "Sea View Lodge",
    checkIn: "28 Dec", checkOut: null, guests: null, from: "Lekki", to: null, taxes: null, clock: null, labels: [],
  };
  const words = (target: Target) => draft(target, raw).questions.map(q => questionWords(q, target));

  test("a ride", () => expect(words(ride)).toEqual([
    { ask: "Is this Uber?", compare: ["Your screen doesn’t show it."] },
    { ask: "Is it the same trip?", compare: ["Asked for: Lekki Phase 1 to Airport", "Your screen: Lekki to (not shown)"] },
    { ask: "Is this UberX?", compare: ["Your screen doesn’t show it."] },
    { ask: "Is it in US dollars?", compare: ["Other currencies use that sign too."] },
  ]));
  test("a hotel", () => expect(words(hotel)).toEqual([
    { ask: "Is this Booking.com?", compare: ["Your screen doesn’t show it."] },
    { ask: "Is it the same hotel?", compare: ["Asked for: Sea View", "Your screen: Sea View Lodge"] },
    { ask: "Are the dates the same?",
      compare: ["Asked for: 28 Dec 2026 to 30 Dec 2026", "Your screen: 28 Dec to (not shown)"] },
    { ask: "Is it for 2 guests?", compare: ["Your screen doesn’t show it."] },
    { ask: "Is it the same room?", compare: ["Asked for: Double Room", "Your screen doesn’t show it."] },
    { ask: "Is it in US dollars?", compare: ["Other currencies use that sign too."] },
  ]));
  test("answering yes to every one is all the server needs", () => {
    const answers = Object.fromEntries(draft(ride, raw).questions.map(q => [q.field, true]));
    expect(buildEntry(ride, raw, { answers }, price("Ada", 1))).toMatchObject({ amountMinor: 2490, currency: "USD" });
  });
});
