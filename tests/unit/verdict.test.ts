import { describe, expect, test } from "vitest";
import { judge, pattern } from "../../convex/verdict";
import type { Absent, Entry, Verdict } from "../../shared/types";

const go = Date.UTC(2026, 11, 28, 7, 14, 50);

function e(id: string, amount: number, overrides: Partial<Entry> = {}): Entry {
  return {
    playerId: id, nickname: id.toUpperCase(), device: "phone", amountMinor: amount, isRange: false,
    currency: "NGN", taxes: "included", clock: "8:14", tzOffsetMin: 60, typed: false, labels: [],
    seen: { app: "seen", place: "seen", dates: "seen", guests: "seen", option: "seen", currency: "seen" },
    mismatchDetail: {}, ...overrides,
  };
}
const run = (entries: Entry[], absent: Absent[] = []) => judge(entries, absent, go);
const reasons = (v: Verdict) => v.excluded.map(x => [x.playerId, x.reason]);
const wrongOption = { seen: { option: "mismatch" as const } };

describe("judge", () => {
  test("three prices", () => expect(run([e("a", 980000), e("b", 1120000), e("c", 1240000)])).toEqual({
    kind: "different", compared: ["a", "b", "c"], excluded: [], absent: [], lowIds: ["a"], highIds: ["c"],
    currency: "NGN", gapMinor: 260000, gapPct: 26.5, onTheirWord: [], basisUnknown: false,
    clockRange: ["8:14", "8:14"], publishable: true,
  }));

  test("the same price", () => expect(run([e("a", 980000), e("b", 980000)])).toMatchObject(
    { kind: "same", gapPct: 0, gapMinor: 0, lowIds: ["a", "b"], highIds: ["a", "b"], publishable: true }));

  test("a mismatched option leaves nothing to compare", () => {
    const v = run([e("a", 980000), e("b", 990000, wrongOption)]);
    expect(v).toEqual({
      kind: "cant_compare", compared: [], lowIds: [], highIds: [], onTheirWord: [], currency: null,
      clockRange: null, gapMinor: 0, gapPct: 0, basisUnknown: false, publishable: false, absent: [],
      excluded: [{ playerId: "b", reason: "option", detail: "This is a different option." }],
    });
  });

  test("the others are still compared", () => {
    const v = run([e("a", 980000), e("b", 990000), e("c", 1240000, wrongOption)]);
    expect(v).toMatchObject({ kind: "different", compared: ["a", "b"] });
    expect(reasons(v)).toEqual([["c", "option"]]);
  });

  test.each([
    ["app", "This is a different app."], ["place", "This is a different place."],
    ["dates", "These are different dates."], ["guests", "This is for a different number of guests."],
    ["option", "This is a different option."], ["currency", "This is a different currency."],
  ] as const)("mismatched %s", (field, detail) => {
    const v = run([e("a", 1, { seen: { [field]: "mismatch" } })]);
    expect(v.excluded).toEqual([{ playerId: "a", reason: field, detail }]);
  });

  test("the first mismatch is reported, with its own words", () => {
    const v = run([e("a", 1, {
      seen: { option: "mismatch", place: "mismatch" }, mismatchDetail: { place: "This is Ikeja, not Yaba." },
    })]);
    expect(v.excluded).toEqual([{ playerId: "a", reason: "place", detail: "This is Ikeja, not Yaba." }]);
  });

  test("different currencies tie", () => {
    const v = run([e("a", 980000), e("b", 2490, { currency: "USD" })]);
    expect(v.kind).toBe("cant_compare");
    expect(v.excluded.map(x => [x.playerId, x.reason, x.detail])).toEqual([
      ["a", "currency", "The prices are in different currencies."],
      ["b", "currency", "The prices are in different currencies."],
    ]);
  });

  test("the smaller currency group is left out", () => {
    const v = run([e("a", 2490, { currency: "USD" }), e("b", 980000), e("c", 990000)]);
    expect(v.compared).toEqual(["b", "c"]);
    expect(v.excluded).toEqual([{ playerId: "a", reason: "currency", detail: "This price is in USD, the others are in NGN." }]);
  });

  test("taxes included and left out tie", () => {
    const v = run([e("a", 980000), e("b", 990000, { taxes: "excluded" })]);
    expect(v.kind).toBe("cant_compare");
    expect(reasons(v)).toEqual([["a", "basis"], ["b", "basis"]]);
    expect(v.excluded[0].detail).toBe("Some prices include taxes and some don't.");
  });

  test.each([
    ["excluded", "included", "This price leaves out taxes, the others include them."],
    ["included", "excluded", "This price includes taxes, the others don't."],
  ] as const)("one price with taxes %s among %s", (odd, rest, detail) => {
    const v = run([e("a", 1, { taxes: odd }), e("b", 2, { taxes: rest }), e("c", 3, { taxes: rest })]);
    expect(v.compared).toEqual(["b", "c"]);
    expect(v.excluded).toEqual([{ playerId: "a", reason: "basis", detail }]);
  });

  test("unknown taxes are compared and flagged", () => expect(
    run([e("a", 980000), e("b", 990000, { taxes: "not_shown" })]),
  ).toMatchObject({ kind: "different", compared: ["a", "b"], basisUnknown: true }));

  test("unknown taxes join the larger group", () => {
    const v = run([
      e("a", 1, { taxes: "not_shown" }), e("b", 2), e("c", 3, { taxes: "excluded" }), e("d", 4, { taxes: "excluded" }),
    ]);
    expect(v.compared).toEqual(["a", "c", "d"]);
    expect(reasons(v)).toEqual([["b", "basis"]]);
  });

  test("unknown taxes join neither of two equal groups", () => {
    const v = run([e("a", 1), e("b", 2, { taxes: "excluded" }), e("c", 3, { taxes: "not_shown" })]);
    expect(v.kind).toBe("cant_compare");
    expect(reasons(v)).toEqual([["a", "basis"], ["b", "basis"], ["c", "basis"]]);
  });

  test("a currency with only unknown taxes is one group", () => {
    const usd = { currency: "USD", taxes: "not_shown" as const };
    expect(run([e("a", 1, usd), e("b", 2, usd), e("c", 3)]).compared).toEqual(["a", "b"]);
  });

  test("clocks two minutes apart", () => expect(
    run([e("a", 1, { clock: "8:16" }), e("b", 2)]),
  ).toMatchObject({ compared: ["a", "b"], clockRange: ["8:14", "8:16"] }));

  test("a clock far from the start", () => {
    const v = run([e("a", 1), e("b", 2, { clock: "8:40" })]);
    expect(v.kind).toBe("cant_compare");
    expect(v.excluded).toEqual([
      { playerId: "b", reason: "moment", detail: "The clock on this screen says 8:40, too far from the start." },
    ]);
  });

  test("offsets -1 to 3 are allowed, -2 and 4 are not", () => {
    expect(run([e("a", 1, { clock: "8:13" }), e("b", 2, { clock: "8:12" })]).excluded[0].playerId).toBe("b");
    expect(run([e("a", 1, { clock: "8:17" }), e("b", 2, { clock: "8:18" })]).excluded[0].playerId).toBe("b");
  });

  test("the clock furthest from the median is dropped, the later one on a tie", () => {
    const v = run([e("a", 1, { clock: "8:13" }), e("b", 2, { clock: "8:15" }), e("c", 3, { clock: "8:17" })]);
    expect(v.compared).toEqual(["a", "b"]);
    expect(v.excluded).toEqual([
      { playerId: "c", reason: "moment", detail: "The clock on this screen says 8:17, too far from the others." },
    ]);
  });

  test("an entry without a clock is not dropped for spread", () => {
    const v = run([e("a", 1, { clock: null }), e("b", 2, { clock: "8:13" }), e("c", 3, { clock: "8:17" })]);
    expect(v.compared).toEqual(["a", "b"]);
  });

  test.each([null, "25:99"])("a laptop with clock %j is compared", clock => expect(
    run([e("a", 1), e("b", 2, { device: "laptop", clock })]),
  ).toMatchObject({ compared: ["a", "b"], clockRange: ["8:14", "8:14"], publishable: true }));

  test("a range is left out", () => {
    const v = run([e("a", 1), e("b", 2, { isRange: true })]);
    expect(v.kind).toBe("cant_compare");
    expect(v.excluded).toEqual([{ playerId: "b", reason: "range", detail: "This is a price range, not one price." }]);
  });

  test("one price and one absent player", () => {
    const absent: Absent[] = [{ playerId: "b", nickname: "B", why: "missing" }];
    expect(run([e("a", 1)], absent)).toMatchObject({ kind: "not_enough", compared: [], absent, currency: null });
  });

  test("a typed price is not publishable", () => expect(
    run([e("a", 1), e("b", 2, { typed: true })]),
  ).toMatchObject({ kind: "different", publishable: false }));

  test("a field taken on their word is not publishable", () => expect(
    run([e("a", 1), e("b", 2, { seen: { guests: "word" } })]),
  ).toMatchObject({ kind: "different", onTheirWord: ["guests"], publishable: false }));

  test.each([
    ["included", "not_shown", false], ["excluded", "not_shown", false], ["not_shown", "included", false],
    ["included", "included", true], ["excluded", "excluded", true], ["not_shown", "not_shown", true],
  ] as const)("prices with taxes %s and %s are compared, and publishable: %j", (some, one, publishable) => expect(
    run([e("a", 1, { taxes: some }), e("b", 2, { taxes: some }), e("c", 3, { taxes: one })]),
  ).toMatchObject({ kind: "different", compared: ["a", "b", "c"], publishable }));

  test("what a price left out says about taxes doesn't matter", () => expect(
    run([e("a", 1), e("b", 2), e("c", 3, { taxes: "excluded" })]),
  ).toMatchObject({ compared: ["a", "b"], publishable: true }));

  test("no entries", () => expect(run([]).kind).toBe("not_enough"));

  test("a shared low price names both", () => expect(
    run([e("a", 1), e("b", 1), e("c", 2)]),
  ).toMatchObject({ lowIds: ["a", "b"], highIds: ["c"] }));

  test("the input is not changed", () => {
    const entries = [e("c", 3, { clock: "8:17" }), e("a", 1, { clock: "8:13" }), e("b", 2, { taxes: "not_shown" })];
    const before = structuredClone(entries);
    run(entries);
    expect(entries).toEqual(before);
  });
});

describe("pattern", () => {
  const names = { a: "Kemi", b: "Tunde" };
  const round = (a: number, b: number) => run([e("a", a), e("b", b)]);
  const kemiHigh = round(2, 1);
  const tundeHigh = round(1, 2);
  const same = round(1, 1);
  const none = run([]);

  test("needs 3 comparable rounds", () => expect(pattern([kemiHigh, kemiHigh, none, none], names)).toBeNull());
  test("Kemi in 4 of 5", () => expect(pattern([kemiHigh, kemiHigh, kemiHigh, kemiHigh, same, none], names))
    .toBe("Kemi had the highest price in 4 of 5 rounds"));
  test("a tie names nobody", () => expect(pattern([kemiHigh, tundeHigh, same], names)).toBeNull());
  test("nobody ever highest", () => expect(pattern([same, same, same], names)).toBeNull());
  test("a shared highest price counts for both", () => {
    const both = run([e("a", 2), e("b", 2), e("c", 1)]);
    expect(pattern([both, both, both], names)).toBeNull();
    expect(pattern([both, both, kemiHigh], names)).toBe("Kemi had the highest price in 3 of 3 rounds");
  });
  test("an unnamed player is never named", () => expect(pattern([kemiHigh, kemiHigh, kemiHigh], {})).toBeNull());
});
