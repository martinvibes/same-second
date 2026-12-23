// What leaves a room for everyone to see, and only with everyone's yes.
import { describe, expect, test } from "vitest";
import { api, internal } from "../../convex/_generated/api";
import type { Doc } from "../../convex/_generated/dataModel";
import {
  at, checked, confirm, fakeClock, good, join, key, rounds, screen, started, start, typed, view, type T,
} from "./game";

fakeClock();

type Play = { prices?: string[]; sample?: boolean; laptops?: number[]; asksReplay?: boolean };

/** A room whose first round is over. Player n locked prices[n - 1] in n * 10 seconds after GO. */
async function played({ prices = ["₦9,800", "₦12,400"], sample = false, laptops = [], asksReplay = false }: Play = {}) {
  const { t, code, ids } = await started(prices.length);
  await t.run(async ctx => {
    for (const room of await ctx.db.query("rooms").collect()) await ctx.db.patch("rooms", room._id, { isSample: sample });
    const people = await ctx.db.query("players").collect();
    for (const n of laptops) await ctx.db.patch("players", people[n - 1]._id, { device: "laptop" });
  });
  if (asksReplay) good(await t.mutation(internal.recordings.openRoom, { code }));
  for (const [i, price] of prices.entries()) {
    await at(t, (i + 1) * 10_000);
    const { entryId } = await checked(t, code, i + 1, screen(price));
    good(await confirm(t, i + 1, entryId));
  }
  expect((await view(t, code, 1)).round!.state).toBe("revealed");
  return { t, code, ids };
}

const agree = (t: T, code: string, n: number, yes = true, number = 1) =>
  t.mutation(api.publish.agree, { code, playerKey: key(n), number, yes });
const question = (t: T, code: string, n: number, number = 1) =>
  t.query(api.publish.question, { code, playerKey: key(n), number });
const replay = (t: T, code: string, n: number, yes = true) =>
  t.mutation(api.recordings.agree, { code, playerKey: key(n), number: 1, yes });
const record = (t: T, code: string, number = 1) => t.mutation(internal.recordings.createFromRound, { code, number });
const publicRows = (t: T) => t.run(ctx => ctx.db.query("publicRounds").collect());
const recordings = (t: T) => t.run(ctx => ctx.db.query("recordings").collect());

const LINE = { app: "uber", kind: "ride", currency: "NGN", prices: 2, gapPct: 26.5, date: "2026-12-23" };
const REFUSED = { problem: "This round can't be made public." };

describe("publishing a round's numbers", () => {
  test("happens with the last yes, and the row holds nothing but the numbers", async () => {
    const { t, code, ids } = await played();
    good(await agree(t, code, 1));
    expect(await publicRows(t)).toEqual([]);
    good(await agree(t, code, 2));
    const [row] = await publicRows(t);
    expect(row).toEqual({ ...LINE, _id: row._id, _creationTime: row._creationTime });
    const text = JSON.stringify(row);
    const [room] = await t.run(ctx => ctx.db.query("rooms").collect());
    const [round] = await rounds(t);
    for (const link of [...ids, room._id, round._id]) expect(text).not.toContain(link);
    // Nor does anything in the room lead to the row.
    expect(JSON.stringify([room, round])).not.toContain(row._id);
  });

  test("what a visitor is sent has no id and no time", async () => {
    const { t, code } = await played();
    for (const n of [1, 2]) good(await agree(t, code, n));
    expect(await t.query(api.publish.latest, {})).toEqual([LINE]);
  });

  test("it's published once, though two people say yes together and then again", async () => {
    const { t, code } = await played({ prices: ["₦9,800", "₦12,400", "₦9,800"] });
    good(await agree(t, code, 1));
    await Promise.all([agree(t, code, 2), agree(t, code, 3)]);
    good(await agree(t, code, 1));
    expect(await publicRows(t)).toHaveLength(1);
    expect((await t.query(api.publish.stats, {})).rounds).toBe(1);
  });

  test("one no keeps it private, until it's changed", async () => {
    const { t, code } = await played();
    good(await agree(t, code, 2, false));
    good(await agree(t, code, 1));
    expect(await publicRows(t)).toEqual([]);
    good(await agree(t, code, 1, false));
    good(await agree(t, code, 2));
    expect(await publicRows(t)).toEqual([]);
    good(await agree(t, code, 1));
    expect(await publicRows(t)).toHaveLength(1);
    expect(await agree(t, code, 2, false)).toEqual({ problem: "This round is already public." });
  });

  test("only the people compared are asked", async () => {
    const { t, code } = await started(3);
    for (const [n, price] of [[1, "₦9,800"], [2, "₦12,400"]] as const) {
      const { entryId } = await (await at(t, n * 1000), checked(t, code, n, screen(price)));
      good(await confirm(t, n, entryId));
    }
    await at(t, 90_000);
    await join(t, code, 4);
    for (const n of [3, 4, 5]) {
      expect(await question(t, code, n)).toBeNull();
      expect(await agree(t, code, n)).toEqual(REFUSED);
    }
    for (const n of [1, 2]) good(await agree(t, code, n));
    expect(await publicRows(t)).toHaveLength(1);
  });

  test("never for a sample, a typed price, something on their word, or nothing to compare", async () => {
    const sample = await played({ sample: true });
    const byHand = await started();
    await at(byHand.t, 1000);
    for (const n of [1, 2]) good(await typed(byHand.t, byHand.code, n));
    const onWord = await started();
    await at(onWord.t, 1000);
    for (const n of [1, 2]) {
      const { entryId } = await checked(onWord.t, onWord.code, n, screen("₦9,800", { from: null, to: null }));
      good(await confirm(onWord.t, n, entryId, { answers: { place: true } }));
    }
    const alone = await started();
    await at(alone.t, 1000);
    const { entryId } = await checked(alone.t, alone.code, 1);
    good(await confirm(alone.t, 1, entryId));
    await at(alone.t, 90_000);
    for (const { t, code } of [sample, byHand, onWord, alone]) {
      expect((await rounds(t))[0].state).toBe("revealed");
      for (const n of [1, 2]) {
        expect(await question(t, code, n)).toBeNull();
        expect(await agree(t, code, n)).toEqual(REFUSED);
      }
      expect(await publicRows(t)).toEqual([]);
    }
  });

  test("while a round is running, the answer is the same whatever has been sent", async () => {
    const { t, code } = await started();
    await at(t, 1000);
    const told = async () => [await question(t, code, 2), await agree(t, code, 2)];
    expect(await told()).toEqual([null, REFUSED]);
    const { entryId } = await checked(t, code, 1);
    good(await confirm(t, 1, entryId));
    expect(await told()).toEqual([null, REFUSED]);
    expect((await rounds(t))[0].publishing).toBeUndefined();
    expect(await agree(t, code, 1, true, 7)).toEqual(REFUSED); // no such round
  });

  test("the question shows the very line that would be public, and who hasn't answered", async () => {
    const { t, code, ids } = await played({ prices: ["₦9,800", "₦12,400", "₦9,800"] });
    const line = { ...LINE, prices: 3 };
    expect(await question(t, code, 1))
      .toEqual({ line, mine: null, waiting: ids, isPublic: false, replay: null });
    good(await agree(t, code, 2, false));
    // Nobody is told who said no.
    expect(await question(t, code, 1)).toMatchObject({ mine: null, waiting: [ids[0], ids[2]] });
    expect(await question(t, code, 2)).toMatchObject({ mine: false });
    for (const n of [1, 2, 3]) good(await agree(t, code, n));
    expect(await question(t, code, 1)).toMatchObject({ mine: true, waiting: [], isPublic: true });
    expect(await t.query(api.publish.latest, {})).toEqual([line]);
  });

  test("an earlier round can still be answered for", async () => {
    const { t, code } = await played();
    await at(t, 30_000);
    good(await start(t, code));
    for (const n of [1, 2]) good(await agree(t, code, n));
    expect(await publicRows(t)).toHaveLength(1);
  });

  test("an app somebody named is only ever “other”", async () => {
    const { t, code } = await played();
    await t.run(async ctx => {
      const [room] = await ctx.db.query("rooms").collect();
      await ctx.db.patch("rooms", room._id, { target: { ...room.target, app: "other", appName: "My Street 5" } as never });
    });
    for (const n of [1, 2]) good(await agree(t, code, n));
    expect(await t.query(api.publish.latest, {})).toEqual([{ ...LINE, app: "other" }]);
  });
});

describe("the public numbers", () => {
  test("with no rounds there is no middle gap", async () => {
    const { t } = await started();
    expect(await t.query(api.publish.stats, {})).toEqual({ rounds: 0, withGap: 0, middleGapPct: null });
    expect(await t.query(api.publish.latest, {})).toEqual([]);
  });

  test("count the rounds, those with a gap however small, and the middle one", async () => {
    const { t, code } = await started();
    const pairs = [["₦9,800", "₦9,800"], ["₦9,800", "₦12,400"], ["₦500,000", "₦500,200"], ["₦10,000", "₦11,000"], ["₦100", "₦150"]];
    for (const [i, pair] of pairs.entries()) {
      const { goAt } = (await rounds(t))[i];
      for (const [p, price] of pair.entries()) {
        await at(t, 1000, goAt);
        const { entryId } = await checked(t, code, p + 1, screen(price, { clock: null }));
        good(await confirm(t, p + 1, entryId));
      }
      for (const n of [1, 2]) good(await agree(t, code, n, true, i + 1));
      await at(t, 30_000, goAt);
      if (i < pairs.length - 1) good(await start(t, code));
    }
    expect((await publicRows(t)).map(row => row.gapPct)).toEqual([0, 26.5, 0.04, 10, 50]);
    expect(await t.query(api.publish.stats, {})).toEqual({ rounds: 5, withGap: 4, middleGapPct: 10 });
  });

  test("the list is newest first, and 50 at most", async () => {
    const { t } = await started();
    await t.run(async ctx => {
      for (let day = 1; day <= 60; day++) {
        const date = new Date(Date.UTC(2026, 0, day)).toISOString().slice(0, 10);
        await ctx.db.insert("publicRounds", { ...LINE, date } as Omit<Doc<"publicRounds">, "_id" | "_creationTime">);
      }
    });
    const dates = (await t.query(api.publish.latest, {})).map(row => row.date);
    expect(dates).toHaveLength(50);
    expect(dates[0]).toBe("2026-03-01");
    expect(dates).toEqual(dates.toSorted().toReversed());
  });
});

describe("recording a round for the home page", () => {
  test("is asked only in a room opened for it, and is a separate yes", async () => {
    const ordinary = await played();
    expect((await question(ordinary.t, ordinary.code, 1))!.replay).toBeNull();
    expect(await replay(ordinary.t, ordinary.code, 1)).toEqual({ problem: "This round isn't being recorded." });

    const { t, code, ids } = await played({ asksReplay: true });
    for (const n of [1, 2]) good(await agree(t, code, n));
    expect((await question(t, code, 1))!.replay).toEqual({ mine: null, waiting: ids, isRecorded: false });
    expect(await record(t, code)).toEqual({ problem: "Not everyone has said yes to a replay." });
    good(await replay(t, code, 1));
    good(await replay(t, code, 2, false));
    expect(await record(t, code)).toEqual({ problem: "Not everyone has said yes to a replay." });
    expect((await question(t, code, 1))!.replay).toEqual({ mine: true, waiting: [], isRecorded: false });
    expect(await recordings(t)).toEqual([]);
    expect(await t.query(api.recordings.current, {})).toBeNull();
  });

  test("keeps devices, prices and times after GO, and nobody's name or place", async () => {
    const { t, code, ids } = await played({ prices: ["₦9,800", "₦12,400", "₦11,200"], laptops: [2], asksReplay: true });
    for (const n of [1, 2, 3]) good(await replay(t, code, n));
    good(await record(t, code));
    const [round] = await rounds(t);
    const shown = await t.query(api.recordings.current, {});
    expect(shown).toEqual({
      appName: "Uber", option: "UberX", date: "2026-12-23", leftOut: 0,
      verdict: { kind: "different", currency: "NGN", gapMinor: 260000, gapPct: 26.5 },
      prices: [
        { name: "Phone 1", amountMinor: 980000, lockedMs: expect.any(Number), lowest: true },
        { name: "Laptop", amountMinor: 1240000, lockedMs: expect.any(Number), lowest: false },
        { name: "Phone 2", amountMinor: 1120000, lockedMs: expect.any(Number), lowest: false },
      ],
      revealMs: round.revealAt! - round.goAt,
    });
    const seconds = shown!.prices.map(p => Math.round(p.lockedMs / 1000));
    expect(seconds).toEqual([10, 20, 30]);
    expect(await publicRows(t)).toEqual([]); // a yes to one isn't a yes to the other
    const stored = JSON.stringify(await recordings(t));
    for (const secret of [...ids, round._id, "P1", "P2", "Station", "Airport"]) expect(stored).not.toContain(secret);
  });

  test("leaves out whoever wasn't compared, and says how many", async () => {
    const { t, code } = await started(3);
    good(await t.mutation(internal.recordings.openRoom, { code }));
    for (const n of [1, 2]) {
      await at(t, n * 1000);
      good(await confirm(t, n, (await checked(t, code, n)).entryId));
    }
    await at(t, 90_000);
    for (const n of [1, 2]) good(await replay(t, code, n));
    good(await record(t, code));
    const shown = (await t.query(api.recordings.current, {}))!;
    expect(shown.prices.map(p => [p.name, p.lowest])).toEqual([["Phone 1", false], ["Phone 2", false]]);
    expect(shown).toMatchObject({ leftOut: 1, verdict: { kind: "same" } });
  });

  test("happens once, after which nobody can take their yes back", async () => {
    const { t, code } = await played({ asksReplay: true });
    for (const n of [1, 2]) good(await replay(t, code, n));
    good(await record(t, code));
    expect(await record(t, code)).toEqual({ problem: "This round is already recorded." });
    expect(await replay(t, code, 1, false)).toEqual({ problem: "This round is already recorded." });
    expect(await recordings(t)).toHaveLength(1);
    expect((await question(t, code, 1))!.replay).toMatchObject({ isRecorded: true });
  });

  test("refuses a room or round that isn't there, and a sample", async () => {
    const { t, code } = await played({ asksReplay: true });
    const nothing = { problem: "There's no round there that could be shown." };
    expect(await record(t, code, 2)).toEqual(nothing);
    const other = code === "0000" ? "0001" : "0000";
    expect(await record(t, other)).toEqual(nothing);
    expect(await t.mutation(internal.recordings.openRoom, { code: other })).toEqual({ problem: "No room has that code." });
    const sample = await played({ sample: true, asksReplay: true });
    expect(await record(sample.t, sample.code)).toEqual(nothing);
  });
});

test("when a price was locked in isn't sent to anyone", async () => {
  const { t, code } = await played();
  const [first] = await t.run(ctx => ctx.db.query("entries").collect());
  expect(first.lockedAt).toBeGreaterThan(0);
  for (const n of [1, 2]) expect(JSON.stringify(await view(t, code, n))).not.toContain(String(first.lockedAt));
});
