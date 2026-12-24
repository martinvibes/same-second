// What leaves a room for everyone to see, and only with everyone's yes.
import { describe, expect, test, vi } from "vitest";
import { api, internal } from "../../convex/_generated/api";
import type { Doc, Id } from "../../convex/_generated/dataModel";
import {
  at, checked, confirm, fakeClock, good, join, key, rounds, rows, screen, START, started, start, typed, view, type T,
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
const replay = (t: T, code: string, n: number, yes = true, number = 1) =>
  t.mutation(api.recordings.agree, { code, playerKey: key(n), number, yes });
const remove = async (t: T, code: string, id: string) =>
  good(await t.mutation(api.rooms.removePlayer, { code, playerKey: key(1), playerId: id as Id<"players"> }));
const record = (t: T, code: string, number = 1) => t.mutation(internal.recordings.createFromRound, { code, number });
const publicRows = (t: T) => t.run(ctx => ctx.db.query("publicRounds").collect());
const recordings = (t: T) => t.run(ctx => ctx.db.query("recordings").collect());

const LINE = { app: "uber", kind: "ride", currency: "NGN", prices: 2, gapPct: 26.5, date: "2026-12-23" };
const REFUSED = { problem: "This round can't be shown outside the room." };
const TOO_LATE = { problem: "The next round has started, so answers to this one are closed." };
const REMOVED = { problem: "Someone we compared was removed from the room, so nothing more can be made public." };

describe("publishing a round's numbers", () => {
  test("happens with the last yes, and the row holds nothing but the numbers", async () => {
    const { t, code, ids } = await played();
    good(await agree(t, code, 1));
    expect(await publicRows(t)).toEqual([]);
    good(await agree(t, code, 2));
    const [row] = await publicRows(t);
    expect(row).toEqual({ ...LINE, shuffle: row.shuffle, _id: row._id, _creationTime: row._creationTime });
    const text = JSON.stringify(row);
    const [room] = await t.run(ctx => ctx.db.query("rooms").collect());
    const [round] = await rounds(t);
    for (const link of [...ids, room._id, round._id]) expect(text).not.toContain(link);
    // Nor does anything in the room lead to the row.
    expect(JSON.stringify([room, round])).not.toContain(row._id);
  });

  test("what a visitor is sent has no id, no time and not the number that orders the list", async () => {
    const { t, code } = await played();
    for (const n of [1, 2]) good(await agree(t, code, n));
    const [{ shuffle }] = await publicRows(t);
    expect(shuffle).toBeTypeOf("number");
    const sent = [await t.query(api.publish.latest, {}), await t.query(api.publish.stats, {}), await question(t, code, 1)];
    expect(sent[0]).toEqual([LINE]);
    expect(JSON.stringify(sent)).not.toContain(String(shuffle));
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

  test("never for a sample, a typed price, something on their word, taxes on one price only, or nothing to compare", async () => {
    const sample = await played({ sample: true });
    const taxed = await started();
    await at(taxed.t, 1000);
    for (const n of [1, 2]) {
      const { entryId } = await checked(taxed.t, taxed.code, n, screen("₦9,800", { taxes: n === 1 ? "Includes taxes" : null }));
      good(await confirm(taxed.t, n, entryId));
    }
    expect((await rows(taxed.t)).map(row => row.entry!.taxes)).toEqual(["included", "not_shown"]);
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
    for (const { t, code } of [sample, taxed, byHand, onWord, alone]) {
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
      .toEqual({ line, mine: null, waiting: ids, allYes: false, isPublic: false, someoneRemoved: false, replay: null });
    good(await agree(t, code, 2, false));
    // Nobody is told who said no.
    expect(await question(t, code, 1)).toMatchObject({ mine: null, waiting: [ids[0], ids[2]] });
    expect(await question(t, code, 2)).toMatchObject({ mine: false });
    for (const n of [1, 2, 3]) good(await agree(t, code, n));
    expect(await question(t, code, 1)).toMatchObject({ mine: true, waiting: [], isPublic: true });
    expect(await t.query(api.publish.latest, {})).toEqual([line]);
  });

  test("the next round closes the questions of the one before", async () => {
    const { t, code } = await played({ asksReplay: true });
    good(await agree(t, code, 1));
    for (const n of [1, 2]) good(await replay(t, code, n));
    await at(t, 40_000);
    good(await start(t, code));
    const [before] = await rounds(t);
    for (const n of [1, 2]) {
      expect(await question(t, code, n)).toBeNull();
      for (const yes of [true, false]) {
        expect(await agree(t, code, n, yes)).toEqual(TOO_LATE);
        expect(await replay(t, code, n, yes)).toEqual(TOO_LATE);
      }
    }
    // Everyone had said yes to this one, but could no longer have changed their mind.
    expect(await record(t, code)).toEqual(TOO_LATE);
    expect((await rounds(t))[0]).toEqual(before);
    expect([await publicRows(t), await recordings(t)]).toEqual([[], []]);
  });

  test("someone removed before answering keeps it private, and can't answer any more", async () => {
    const { t, code, ids } = await played({ prices: ["₦9,800", "₦12,400", "₦9,800"], asksReplay: true });
    await remove(t, code, ids[2]);
    expect(await question(t, code, 1)).toMatchObject({ someoneRemoved: true, isPublic: false });
    expect(await question(t, code, 3)).toBeNull();
    for (const n of [1, 2]) {
      expect(await agree(t, code, n)).toEqual(REMOVED);
      expect(await replay(t, code, n)).toEqual(REMOVED);
    }
    expect(await agree(t, code, 3)).toEqual(REFUSED);
    expect(await record(t, code)).toEqual(REMOVED);
    expect([await publicRows(t), await recordings(t)]).toEqual([[], []]);
  });

  test("so does someone removed after their yes, who can't take it back", async () => {
    const { t, code, ids } = await played({ prices: ["₦9,800", "₦12,400", "₦9,800"], asksReplay: true });
    good(await agree(t, code, 3));
    good(await agree(t, code, 2));
    for (const n of [1, 2, 3]) good(await replay(t, code, n));
    await remove(t, code, ids[2]);
    expect(await agree(t, code, 1)).toEqual(REMOVED); // the last yes
    expect(await record(t, code)).toEqual(REMOVED);
    expect([await publicRows(t), await recordings(t)]).toEqual([[], []]);
  });

  test("what was public or recorded before someone was removed is still said to be", async () => {
    const { t, code, ids } = await played({ asksReplay: true });
    for (const n of [1, 2]) { good(await agree(t, code, n)); good(await replay(t, code, n)); }
    good(await record(t, code));
    await remove(t, code, ids[1]);
    expect(await question(t, code, 1)).toMatchObject({ isPublic: true, replay: { isRecorded: true } });
    expect(await agree(t, code, 1, false)).toEqual({ problem: "This round is already public." });
    expect(await replay(t, code, 1, false)).toEqual({ problem: "This round is already recorded." });
  });

  test("removing someone who wasn't compared changes nothing", async () => {
    const { t, code, ids } = await started(3);
    await at(t, 1000);
    for (const n of [1, 2]) good(await confirm(t, n, (await checked(t, code, n)).entryId));
    await at(t, 95_000);
    await remove(t, code, ids[2]);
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

describe("how many rounds go public in a day", () => {
  const FULL = { problem: "Too many rounds went public today, so this one stays private for now." };
  const DAY = 24 * 3_600_000;
  const MIDNIGHT = Date.parse("2026-12-24T00:00:00Z");

  /** One room whose round can be published again and again. The last yes comes from `ip`. */
  async function setUp() {
    const { t, code } = await played();
    const [{ _id }] = await rounds(t);
    const from = (ip: string) => t.withRequestMetadata({ ip }) as unknown as T;
    const publish = async (ip: string) => {
      await t.run(ctx => ctx.db.patch("rounds", _id, { published: false, publishing: undefined }));
      good(await agree(t, code, 1));
      return agree(from(ip), code, 2);
    };
    const total = async () => (await t.query(api.publish.stats, {})).rounds;
    return { t, code, from, publish, total };
  }

  test("is 10 from one address, and a yes too many isn't saved", async () => {
    const { t, code, from, publish, total } = await setUp();
    for (let i = 0; i < 10; i++) good(await publish("203.0.113.7"));
    expect(await publish("203.0.113.7")).toEqual(FULL);
    expect([await total(), (await publicRows(t)).length]).toEqual([10, 10]);
    expect(await question(t, code, 2)).toMatchObject({ mine: null, isPublic: false, allYes: false });
    // A no is always taken, and so is a yes that isn't the last.
    good(await agree(from("203.0.113.7"), code, 1, false));
    good(await agree(from("203.0.113.7"), code, 2));
    expect(await agree(from("203.0.113.7"), code, 1)).toEqual(FULL);
    good(await agree(from("203.0.113.8"), code, 1));
    expect(await total()).toBe(11);
  });

  test("is 100 in all, and one that was refused doesn't count", async () => {
    const { publish, total } = await setUp();
    for (let i = 0; i < 25; i++) await publish("203.0.113.100");
    for (let i = 0; i < 90; i++) good(await publish(`203.0.113.${i % 9}`));
    expect(await publish("203.0.113.50")).toEqual(FULL);
    expect(await total()).toBe(100);
    vi.setSystemTime(MIDNIGHT);
    good(await publish("203.0.113.100"));
  });

  test("starts again at midnight UTC and not before, though old counts are swept away", async () => {
    const { t, publish, total } = await setUp();
    await t.run(async ctx => {
      for (const room of await ctx.db.query("rooms").collect()) await ctx.db.patch("rooms", room._id, { expiresAt: START + 9 * DAY });
    });
    for (let i = 0; i < 10; i++) good(await publish("203.0.113.7"));
    vi.setSystemTime(MIDNIGHT - 60_000);
    expect(await publish("203.0.113.7")).toEqual(FULL);
    vi.setSystemTime(MIDNIGHT);
    for (let i = 0; i < 10; i++) good(await publish("203.0.113.7"));
    vi.setSystemTime(START + 25.5 * 3_600_000);
    await t.mutation(internal.expiry.limits, {});
    expect(await publish("203.0.113.7")).toEqual(FULL);
    expect(await total()).toBe(20);
  });
});

describe("the public numbers", () => {
  test("with no rounds there is no middle gap", async () => {
    const { t } = await started();
    expect(await t.query(api.publish.stats, {})).toEqual({ rounds: 0, withGap: 0, middleGapPct: null });
    expect(await t.query(api.publish.latest, {})).toEqual([]);
  });

  test("count the rounds, those with a gap however small, and the middle one: halfway between two if they're even", async () => {
    const { t, code } = await started();
    const middles: (number | null)[] = [];
    const pairs = [["₦9,800", "₦9,800"], ["₦9,800", "₦12,400"], ["₦500,000", "₦500,200"], ["₦10,000", "₦11,000"], ["₦100", "₦150"]];
    for (const [i, pair] of pairs.entries()) {
      const { goAt } = (await rounds(t))[i];
      for (const [p, price] of pair.entries()) {
        await at(t, 1000, goAt);
        const { entryId } = await checked(t, code, p + 1, screen(price, { clock: null }));
        good(await confirm(t, p + 1, entryId));
      }
      for (const n of [1, 2]) good(await agree(t, code, n, true, i + 1));
      middles.push((await t.query(api.publish.stats, {})).middleGapPct);
      await at(t, 30_000, goAt);
      if (i < pairs.length - 1) good(await start(t, code));
    }
    const rows = await publicRows(t);
    expect(rows.map(row => row.gapPct)).toEqual([0, 26.5, 0.04, 10, 50]);
    expect(new Set(rows.map(row => row.shuffle)).size).toBe(5); // each its own, whatever the gap
    expect(middles).toEqual([0, 13.3, 0.04, 5, 10]);
    expect(await t.query(api.publish.stats, {})).toEqual({ rounds: 5, withGap: 4, middleGapPct: 10 });
  });

  test("a middle halfway between no gap and a tiny one is still a gap", async () => {
    const { t, code } = await played({ prices: ["₦500,000", "₦500,200"] });
    const [round] = await rounds(t);
    for (const n of [1, 2]) good(await agree(t, code, n));
    await t.run(ctx => ctx.db.patch("rounds", round._id, {
      published: false, publishing: {}, verdict: { ...round.verdict!, gapMinor: 0 },
    }));
    for (const n of [1, 2]) good(await agree(t, code, n));
    expect(await t.query(api.publish.stats, {})).toEqual({ rounds: 2, withGap: 1, middleGapPct: 0.02 });
  });

  test("one we take down leaves the list and the totals together", async () => {
    const { t, code } = await played();
    const [round] = await rounds(t);
    for (const n of [1, 2]) good(await agree(t, code, n));
    await t.run(ctx => ctx.db.patch("rounds", round._id, {
      published: false, publishing: {}, verdict: { ...round.verdict!, gapPct: 10 },
    }));
    for (const n of [1, 2]) good(await agree(t, code, n));
    const [first, second] = await publicRows(t);
    await t.mutation(internal.publish.unpublish, { id: first._id });
    expect((await t.query(api.publish.latest, {})).map(row => row.gapPct)).toEqual([10]);
    expect(await t.query(api.publish.stats, {})).toEqual({ rounds: 1, withGap: 1, middleGapPct: 10 });
    await expect(t.mutation(internal.publish.unpublish, { id: first._id })).rejects.toThrow("No public round has this id.");
    await t.mutation(internal.publish.unpublish, { id: second._id });
    expect(await t.query(api.publish.latest, {})).toEqual([]);
    expect(await t.query(api.publish.stats, {})).toEqual({ rounds: 0, withGap: 0, middleGapPct: null });
  });

  const listed = async (published: (typeof LINE & { shuffle: number })[]) => {
    const { t } = await started();
    await t.run(async ctx => {
      for (const row of published) await ctx.db.insert("publicRounds", row as Omit<Doc<"publicRounds">, "_id" | "_creationTime">);
    });
    return t.query(api.publish.latest, {});
  };

  test("the order within a day follows neither when each was published nor its gap", async () => {
    const day = [[0, 0.3], [40, 0.1], [4, 0.8], [0, 0.9], [26.5, 0.5]].map(([gapPct, shuffle]) => ({ ...LINE, gapPct, shuffle }));
    const first = await listed(day);
    expect(first.map(row => row.gapPct)).toEqual([0, 4, 26.5, 0, 40]);
    expect(await listed(day.toReversed())).toEqual(first);
  });

  test("on a day with more than fit, equal prices are listed as often as big gaps", async () => {
    const day = Array.from({ length: 100 }, (_, i) => ({ ...LINE, gapPct: i % 2 ? 40 : 0, shuffle: i / 100 }));
    const gaps = (await listed(day)).map(row => row.gapPct);
    expect([gaps.length, gaps.filter(gap => gap === 0).length]).toEqual([50, 25]);
  });

  test("the list is newest first, and 50 at most", async () => {
    const days = Array.from({ length: 60 }, (_, i) => new Date(Date.UTC(2026, 0, i + 1)).toISOString().slice(0, 10));
    const dates = (await listed(days.map((date, i) => ({ ...LINE, date, shuffle: (i * 7 % 60) / 60 })))).map(row => row.date);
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
    expect((await question(t, code, 1))!.replay).toEqual({ mine: null, waiting: ids, allYes: false, isRecorded: false });
    expect(await record(t, code)).toEqual({ problem: "Not everyone has said yes to a replay." });
    good(await replay(t, code, 1));
    good(await replay(t, code, 2, false));
    expect(await record(t, code)).toEqual({ problem: "Not everyone has said yes to a replay." });
    expect((await question(t, code, 1))!.replay).toEqual({ mine: true, waiting: [], allYes: false, isRecorded: false });
    expect(await recordings(t)).toEqual([]);
    expect(await t.query(api.recordings.current, {})).toBeNull();
    good(await replay(t, code, 2)); // everyone has said yes, and nothing is recorded until we do it
    expect((await question(t, code, 1))!.replay).toEqual({ mine: true, waiting: [], allYes: true, isRecorded: false });
  });

  test("needs to know when each price was locked in", async () => {
    const { t, code } = await played({ asksReplay: true });
    for (const n of [1, 2]) good(await replay(t, code, n));
    await t.run(async ctx => ctx.db.patch("entries", (await ctx.db.query("entries").first())!._id, { lockedAt: undefined }));
    expect(await record(t, code)).toEqual({ problem: "It isn't known when every price was locked in." });
    expect(await recordings(t)).toEqual([]);
    expect((await rounds(t))[0].recorded).toBeUndefined();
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
    expect(await record(t, code, 2)).toEqual(REFUSED);
    const other = code === "0000" ? "0001" : "0000";
    expect(await record(t, other)).toEqual({ problem: "No room has that code." });
    expect(await t.mutation(internal.recordings.openRoom, { code: other })).toEqual({ problem: "No room has that code." });
    const sample = await played({ sample: true, asksReplay: true });
    expect(await record(sample.t, sample.code)).toEqual(REFUSED);
  });
});

test("when a price was locked in isn't sent to anyone", async () => {
  const { t, code } = await played();
  const [first] = await t.run(ctx => ctx.db.query("entries").collect());
  expect(first.lockedAt).toBeGreaterThan(0);
  for (const n of [1, 2]) expect(JSON.stringify(await view(t, code, n))).not.toContain(String(first.lockedAt));
});

test("the room goes after 24 hours with its answers and times, and what was made public stays", async () => {
  const { t, code } = await played({ asksReplay: true });
  for (const n of [1, 2]) { good(await agree(t, code, n)); good(await replay(t, code, n)); }
  good(await record(t, code));
  const [round] = await rounds(t);
  expect([round.publishing, round.recording].map(said => Object.values(said!))).toEqual([[true, true], [true, true]]);
  expect((await rows(t)).every(row => row.lockedAt)).toBe(true);
  const shown = async () => [
    await t.query(api.publish.latest, {}), await t.query(api.publish.stats, {}), await t.query(api.recordings.current, {}),
  ];
  const before = await shown();

  vi.setSystemTime(START + 24 * 3_600_000);
  await t.mutation(internal.expiry.rooms, {});
  const left = await t.run(async ctx => [
    ...await ctx.db.query("rooms").collect(), ...await ctx.db.query("players").collect(),
    ...await ctx.db.query("rounds").collect(), ...await ctx.db.query("entries").collect(),
  ]);
  expect(left).toEqual([]); // the answers were on the round, and each time on its price
  expect([await publicRows(t), await recordings(t)].map(kept => kept.length)).toEqual([1, 1]);
  expect(await shown()).toEqual(before);
  expect(before[1]).toEqual({ rounds: 1, withGap: 1, middleGapPct: 26.5 });
});
