import { describe, expect, test } from "vitest";
import { runAll, type Io } from "../../scripts/readerRun";
import { parseArgs, readLabels, score, summary, type Label, type Result } from "../../scripts/readerScore";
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

const result: Result = { outcome: "exact", clockRight: null, costUsd: 0.01, seconds: 2, status: null };

test("summary counts, adds up the cost and takes the median time", () => {
  expect(summary([
    { ...result, clockRight: true, seconds: 1 },
    { ...result, clockRight: false, seconds: 9 },
    { ...result, outcome: "invented" },
  ])).toEqual([
    "exact 2, wrong 0, couldn't read 0, invented 1, of 3",
    "clocks right 1 of 2",
    "cost $0.0300, median 2.0 s",
  ]);
});

test("service failures are counted apart, and the check is called incomplete", () => {
  const failed: Result = { ...result, outcome: "service", seconds: 60, status: 429 };
  expect(summary([result, failed, { ...failed, status: null }, failed])).toEqual([
    "exact 1, wrong 0, couldn't read 0, invented 0, of 1",
    "clocks right 0 of 0",
    "cost $0.0400, median 2.0 s",
    "service failures 3 (status 429, none)",
    "The check is incomplete: the service failed, so these numbers can't decide it.",
  ]);
  expect(summary([failed])[2]).toBe("cost $0.0100, median 0.0 s");
});

describe("running the screenshots", () => {
  const labels = ["a", "b", "c", "d"].map(file => ({ ...label, file: `${file}.png` }));
  const good = { raw: reading(["UberX", "₦9,800"]), costUsd: 0.01, seconds: 1 };
  /** Storage as a set of file names: an upload adds one, a completed read takes it away. */
  function fake(over: Partial<Io> = {}) {
    const stored = new Set<string>();
    const uploads: string[] = [];
    const io: Io = {
      upload: async l => {
        uploads.push(l.file);
        stored.add(l.file);
        return l.file;
      },
      read: async id => {
        stored.delete(id);
        return good;
      },
      remove: async id => {
        stored.delete(id);
      },
      ...over,
    };
    return { io, stored, uploads };
  }
  const later = () => new Promise(resolve => setTimeout(resolve, 5));

  test("scores every screenshot", async () => {
    const { io, stored } = fake();
    const seen: string[] = [];
    const run = await runAll(labels, 2, io, file => seen.push(file));
    expect(run).toMatchObject({ failed: null, left: 0 });
    expect(run.results.map(r => r.outcome)).toEqual(["exact", "exact", "exact", "exact"]);
    expect(seen.toSorted()).toEqual(["a.png", "b.png", "c.png", "d.png"]);
    expect(stored.size).toBe(0);
  });

  test("a service failure isn't a failed reading", async () => {
    const { io } = fake({ read: async () => ({ raw: null, costUsd: 0.02, seconds: 1, reason: "service", status: 404 }) });
    const run = await runAll(labels.slice(0, 1), 5, io);
    expect(run.results).toEqual([{ outcome: "service", clockRight: null, costUsd: 0.02, seconds: 1, status: 404 }]);
  });

  test.each(["timeout", "bad_reply"] as const)("a %s is a failed reading", async reason => {
    const { io } = fake({ read: async () => ({ raw: null, costUsd: 0.02, seconds: 1, reason, status: null }) });
    expect((await runAll(labels.slice(0, 1), 5, io)).results[0].outcome).toBe("couldn't read");
  });

  test("after a failure, work in flight finishes, nothing new starts and nothing is left stored", async () => {
    const { io, stored, uploads } = fake();
    const finished: string[] = [];
    const run = await runAll(labels, 2, {
      ...io,
      read: async id => {
        if (id === "a.png") throw new Error("SECRET");
        await later();
        finished.push(id);
        return io.read(id);
      },
    });
    expect(run).toMatchObject({ failed: "a.png", left: 0 });
    expect(finished).toEqual(["b.png"]);
    expect(uploads).toEqual(["a.png", "b.png"]);
    expect(stored.size).toBe(0);
  });

  test("uploads that can't be deleted are counted", async () => {
    const { io } = fake({
      read: async () => {
        throw new Error("down");
      },
      remove: async () => {
        throw new Error("down");
      },
    });
    expect(await runAll(labels, 2, io)).toMatchObject({ failed: "a.png", left: 2, results: [] });
  });

  test("a failed upload stops the run", async () => {
    const { io, uploads } = fake({
      upload: async () => {
        throw new Error("down");
      },
    });
    expect(await runAll(labels, 1, io)).toMatchObject({ failed: "a.png", left: 0 });
    expect(uploads).toEqual([]);
  });

  test("being told to stop starts nothing new", async () => {
    const { io, uploads } = fake();
    let stop = false;
    await runAll(labels, 1, io, () => {
      stop = true;
    }, () => stop);
    expect(uploads).toEqual(["a.png"]);
  });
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
