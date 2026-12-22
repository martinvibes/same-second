import { describe, expect, test } from "vitest";
import { parseArgs, readLabels, score, summary, type Label } from "../../scripts/readerScore";
import type { RawReading } from "../../shared/types";

const label: Label = {
  file: "a shot.png", app: "Uber", priceText: "₦9,800", option: "UberX", clock: "8:14", currency: "NGN",
  otherPrices: ["₦12,000", "₦10,500"],
};
const reading = (...offers: [string | null, string | null][]): RawReading => ({
  isPriceScreen: true, appName: "Uber", offers: offers.map(([option, priceText]) => ({ option, priceText })),
  hotelName: null, checkIn: null, checkOut: null, guests: null, from: null, to: null, taxes: null,
  clock: "8:14", labels: [],
});
const outcome = (raw: RawReading | null, over: Partial<Label> = {}) => score({ ...label, ...over }, raw).outcome;
const one = (priceText: string | null, over: Partial<Label> = {}) => outcome(reading(["UberX", priceText]), over);

describe("score", () => {
  test("picks the labelled ride and finds its price", () =>
    expect(outcome(reading(["Comfort", "₦12,000"], ["Uber X", "₦9,800"]))).toBe("exact"));
  test.each(["CAD", "USD"])("a plain dollar sign fits %s", currency =>
    expect(one("$24.90", { priceText: "$24.90", currency, otherPrices: [] })).toBe("exact"));
  test("yen have no decimals", () =>
    expect(one("¥900", { priceText: "¥900", currency: "JPY", otherPrices: [] })).toBe("exact"));
  test("a screen that shows no currency", () =>
    expect(one("9,800", { priceText: "9,800", otherPrices: [] })).toBe("exact"));
  test("a hotel's only room, whatever it's called", () => expect(outcome(reading(["Twin", "₦9,800"]),
    { app: "Booking.com", option: "Double Room" })).toBe("exact"));

  test("a failed read", () => expect(outcome(null)).toBe("couldn't read"));
  test.each([[null], ["₦9,8OO"]])("price %s", priceText => expect(one(priceText)).toBe("couldn't read"));
  test("no offer matched", () => expect(outcome(reading(["Comfort", "₦12,000"]))).toBe("couldn't read"));
  test("the right number with the currency dropped", () => expect(one("9,800")).toBe("couldn't read"));
  test("not a price screen, but the label has a price", () =>
    expect(outcome({ ...reading(), isPriceScreen: false })).toBe("couldn't read"));

  test("another price from the screen", () => expect(one("₦12,000")).toBe("wrong"));
  test("a crossed-out price without its currency", () => expect(one("12,000")).toBe("wrong"));

  test.each(["₦9,900", "€9,800", "$9,800.50", "9,900"])("%s isn't on the screen", priceText =>
    expect(one(priceText)).toBe("invented"));
  test("a made-up price on another offer still counts", () =>
    expect(outcome(reading(["UberX", "₦9,800"], ["Black", "₦99,000"]))).toBe("invented"));

  const nothing = { priceText: null, option: null, clock: null, currency: null, otherPrices: [] };
  test("a screen with no price", () => {
    expect(outcome({ ...reading(["x", "₦1"]), isPriceScreen: false }, nothing)).toBe("exact");
    expect(outcome(reading(), nothing)).toBe("exact");
    expect(outcome(reading([null, "₦1"]), nothing)).toBe("invented");
    expect(outcome(reading([null, null]), nothing)).toBe("couldn't read");
    expect(outcome(null, nothing)).toBe("couldn't read");
  });

  test("the clock is counted only when labelled", () => {
    expect(score(label, reading()).clockRight).toBe(true);
    expect(score(label, { ...reading(), clock: "8:15" }).clockRight).toBe(false);
    expect(score(label, null).clockRight).toBe(false);
    expect(score({ ...label, clock: null }, reading()).clockRight).toBeNull();
  });
});

test("summary counts, adds up the cost and takes the median time", () => {
  const result = { clockRight: null, costUsd: 0.01, seconds: 2 };
  expect(summary([
    { ...result, outcome: "exact", clockRight: true, seconds: 1 },
    { ...result, outcome: "exact", clockRight: false, seconds: 9 },
    { ...result, outcome: "invented" },
  ])).toEqual([
    "exact 2, wrong 0, couldn't read 0, invented 1, of 3",
    "clocks right 1 of 2",
    "cost $0.0300, median 2.0 s",
  ]);
});

describe("arguments", () => {
  test("a model and an optional limit", () => {
    expect(parseArgs(["--model", "vendor/m"])).toEqual({ model: "vendor/m", limit: Infinity });
    expect(parseArgs(["--limit", "20", "--model", "vendor/m"])).toEqual({ model: "vendor/m", limit: 20 });
  });
  test.each([[[]], [["--model"]], [["--model", "--limit"]], [["--model", "m", "--limit", "0"]],
    [["--model", "m", "--limit", "two"]], [["--model", "m", "--fast", "1"]]])("%j is refused", argv =>
    expect(parseArgs(argv)).toEqual({
      problem: "Usage: node scripts/reader-accuracy.ts --model <id> [--limit n]",
    }));
});

describe("labels", () => {
  test("a good file", () => expect(readLabels(JSON.stringify([label]))).toEqual([label]));
  test("not JSON", () => expect(readLabels("[")).toEqual({ problem: "labels.json isn't a list of labels." }));
  test("not a list", () => expect(readLabels("{}")).toEqual({ problem: "labels.json isn't a list of labels." }));
  test.each([
    { file: undefined }, { app: 1 }, { otherPrices: undefined }, { priceText: "lots" }, { currency: null },
    { currency: "USD" }, { file: "shot.heic" },
  ])("%j is refused", over => expect(readLabels(JSON.stringify([label, { ...label, ...over }])))
    .toEqual({ problem: "Label 2 in labels.json is incomplete or doesn't add up." }));
});
