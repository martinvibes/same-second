import { Workpool } from "@convex-dev/workpool";
import { describe, expect, test, vi } from "vitest";
import { api, internal } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import crons from "../../convex/crons";
import { rateLimiter } from "../../convex/limits";
import { presence } from "../../convex/players";
import {
  at, begin, checked, confirm, fakeClock, fileExists, GO, image, key, room, rounds, rows, screen, sent, start,
  good, START, started, typed, view, type T,
} from "./game";
import { initTest } from "./setup";

fakeClock();

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** Moves the clock on, running what comes due. */
async function pass(t: T, ms: number) {
  vi.advanceTimersByTime(ms);
  await t.finishInProgressScheduledFunctions();
}
/** Runs whatever was asked to run at once, and whatever that asks for. */
async function drain(t: T) {
  for (let i = 0; i < 100; i++) await pass(t, 1);
}
const pictures = (t: T) => t.mutation(internal.cleanup.pictures, {});
const uploads = (t: T) => t.mutation(internal.cleanup.uploads, {});
const expired = (t: T) => t.mutation(internal.expiry.rooms, {});

/** Two phones send, confirm, and so are revealed. */
async function revealed() {
  const made = await started(2);
  const { t, code } = made;
  await at(t, 1000);
  const mine = [await checked(t, code, 1), await checked(t, code, 2)];
  for (const [i, m] of mine.entries()) await confirm(t, i + 1, m.entryId);
  const revealAt = (await view(t, code, 1)).round!.revealAt!;
  return { ...made, mine, revealAt };
}

const kept = async (t: T) => (await rows(t)).map(r => [r.storageId, r.raw, r.readAt, r.address]);
const NOTHING = [undefined, undefined, undefined, undefined];

describe("pictures and what was read from them", () => {
  test("are there 59 minutes after the round ended and gone after 61", async () => {
    const { t, mine, revealAt } = await revealed();
    await pass(t, revealAt + 59 * MIN - Date.now());
    await pictures(t);
    for (const m of mine) expect(await fileExists(t, m.storageId)).toBe(true);
    expect((await rows(t))[0]!.raw).toBeDefined();

    await pass(t, 2 * MIN);
    for (const m of mine) expect(await fileExists(t, m.storageId)).toBe(false);
    expect(await kept(t)).toEqual([NOTHING, NOTHING]);
    // The confirmed numbers stay with the room.
    for (const row of await rows(t)) expect(row.entry?.amountMinor).toBe(980_000);
  });

  test("go on the hour, without waiting for the next sweep", async () => {
    const { t, mine, revealAt } = await revealed();
    await pass(t, revealAt + HOUR - Date.now() - 1);
    expect(await fileExists(t, mine[0]!.storageId)).toBe(true);
    await pass(t, 1);
    expect(await fileExists(t, mine[0]!.storageId)).toBe(false);
  });

  test("go with the sweep if the timed run was missed", async () => {
    const { t, mine, revealAt } = await revealed();
    vi.setSystemTime(revealAt + HOUR - 1000); // no timers fire
    await pictures(t);
    expect(await fileExists(t, mine[0]!.storageId)).toBe(true);
    vi.setSystemTime(revealAt + HOUR);
    await pictures(t);
    expect(await fileExists(t, mine[0]!.storageId)).toBe(false);
    expect(await kept(t)).toEqual([NOTHING, NOTHING]);
  });

  test("go from a round that was never revealed, which is closed first", async () => {
    const { t, code } = await started(2);
    await at(t, 1000);
    const { storageId } = await sent(t, code, 1);
    await t.run(async ctx => {
      for (const row of await ctx.db.query("entries").collect()) await ctx.db.patch("entries", row._id, { address: "x" });
    });
    const hardStop = GO + 90_000 + 80_000;
    vi.setSystemTime(hardStop + HOUR - 1000); // the scheduled deadlines never run
    await pictures(t);
    expect(await fileExists(t, storageId)).toBe(true);
    vi.setSystemTime(hardStop + HOUR);
    await pictures(t);
    expect(await fileExists(t, storageId)).toBe(false);
    for (const row of await kept(t)) expect(row).toEqual(NOTHING);
    expect((await view(t, code, 1)).round!.state).toBe("revealed");
  });

  test("of a round still running are left alone", async () => {
    const { t, code } = await started(2);
    await at(t, 1000);
    const { storageId } = await sent(t, code, 1);
    await pictures(t);
    await uploads(t);
    expect(await fileExists(t, storageId)).toBe(true);
    expect((await rows(t))[0]!.storageId).toBe(storageId);
  });

  test("that were already deleted don't stop the rest", async () => {
    const { t, mine, revealAt } = await revealed();
    await t.run(ctx => ctx.storage.delete(mine[0]!.storageId));
    await pass(t, revealAt + HOUR - Date.now());
    expect(await fileExists(t, mine[1]!.storageId)).toBe(false);
    expect(await kept(t)).toEqual([NOTHING, NOTHING]);
  });
});

// /privacy says what stays with the room once the picture and its reading are gone. This is that list.
test("after the wipe, a row keeps the confirmed price and a few words from the screen", async () => {
  const { t, code } = await started(2);
  await at(t, 1000);
  const raw = screen("₦9,800", {
    offers: [{ option: "UberXL", priceText: "₦9,800" }], labels: ["Busy time"], clock: "11:00", taxes: "incl. taxes",
  });
  const first = await checked(t, code, 1, raw);
  expect(await confirm(t, 1, first.entryId, { offerIndex: 0 })).toEqual({ ok: true });
  await typed(t, code, 2);
  await pass(t, 2 * HOUR);

  const [row] = await rows(t);
  expect(Object.keys(row!).sort()).toEqual(["_creationTime", "_id", "aiDown", "attempt", "confirmBy", "entry",
    "lockedAt", "pickedAt", "playerId", "roundId", "status"]);
  expect(Object.keys(row!.entry!).sort()).toEqual(["amountMinor", "clock", "currency", "device", "isRange", "labels",
    "mismatchDetail", "nickname", "playerId", "seen", "taxes", "typed", "tzOffsetMin"]);
  // Words off the screen: the notes beside the price, its clock, and what didn't match.
  expect(row!.entry).toMatchObject({ labels: ["Busy time"], clock: "11:00" });
  expect(row!.entry!.mismatchDetail.option).toBe("UberXL, but the round is for UberX");
  const [round] = await rounds(t);
  expect(round!.verdict!.excluded.map(e => e.detail)).toContain("UberXL, but the round is for UberX");
});

describe("more rounds than one sweep takes", () => {
  test("are all wiped, a full batch of full rounds staying inside a mutation's limits", { timeout: 60_000 }, async () => {
    const { t } = await room(12, { transactionLimits: true });
    const { roomId, playerIds } = await t.run(async ctx => ({
      roomId: (await ctx.db.query("rooms").first())!._id,
      playerIds: (await ctx.db.query("players").collect()).map(p => p._id),
    }));
    for (let number = 1; number <= 45; number++) {
      await t.run(async ctx => {
        const roundId = await ctx.db.insert("rounds",
          { roomId, number, state: "revealed", playerIds, goAt: START, captureEndsAt: START, revealAt: START });
        for (const playerId of playerIds) {
          const storageId = await ctx.storage.store(new Blob(["x"]));
          await ctx.db.insert("entries", { roundId, playerId, attempt: 1, status: "out", storageId });
        }
      });
    }
    vi.setSystemTime(START + 2 * HOUR);
    await pictures(t);
    expect((await count(t)).files).toBe(5 * 12);
    await drain(t);
    expect((await count(t)).files).toBe(0);
    expect((await rounds(t)).every(r => r.wiped)).toBe(true);
  });
});

// A cursor is only good for the very query that made it, and a real backend refuses it otherwise
// (convex-test doesn't). So every run of a sweep must be asked for with the first run's time bound.
describe("a sweep's later pages", () => {
  const args = (t: T, name: string) => t.run(async ctx =>
    (await ctx.db.system.query("_scheduled_functions").collect())
      .filter(s => s.name === name).map(s => s.args[0] as { cursor?: string; before: number }));

  /** 120 expired rooms, each with a finished round: three pages for both sweeps. */
  async function many() {
    const t = initTest();
    await t.run(async ctx => {
      for (let n = 0; n < 120; n++) {
        const roomId = await ctx.db.insert("rooms", {
          code: String(n).padStart(4, "0"), hostSince: START, isSample: false, expiresAt: START + n,
          target: { kind: "ride", app: "uber", appName: "Uber", pickup: "a", dropoff: "b", option: "UberX" },
        });
        await ctx.db.insert("rounds",
          { roomId, number: 1, state: "revealed", playerIds: [], goAt: START, captureEndsAt: START, revealAt: START });
      }
    });
    vi.setSystemTime(START + 2 * HOUR);
    return t;
  }

  test.each([["cleanup:pictures", pictures], ["expiry:rooms", expired]])(
    "of %s ask with the same bound, however late they run", async (name, sweep) => {
      const t = await many();
      await sweep(t);
      const [first] = await args(t, name);
      expect(first!.before).toBeGreaterThanOrEqual(START + 2 * HOUR);
      expect(first!.cursor).toEqual(expect.any(String));
      vi.setSystemTime(START + 3 * HOUR);
      await drain(t);
      const all = await args(t, name);
      expect(all).toHaveLength(2);
      expect(all.map(a => a.before)).toEqual([first!.before, first!.before]);
    });

  test("of expiry:rooms keep the bound when the first page runs out of budget", async () => {
    const t = await many();
    await t.run(async ctx => {
      const roomId = (await ctx.db.query("rooms").withIndex("by_expiry").first())!._id;
      for (let n = 0; n < 600; n++) {
        await ctx.db.insert("players", { roomId, nickname: "P", keyHash: `${n}`, device: "phone", tzOffsetMin: 0 });
      }
    });
    await expired(t);
    const [first] = await args(t, "expiry:rooms");
    expect(first).toEqual({ before: expect.any(Number) });
    vi.setSystemTime(START + 3 * HOUR);
    await drain(t);
    for (const later of await args(t, "expiry:rooms")) expect(later.before).toBe(first!.before);
    expect(await count(t)).toMatchObject({ rooms: 0, players: 0 });
  });
});

test("a room that has closed starts no new round", async () => {
  const { t, code } = await room(2);
  vi.setSystemTime(START + DAY);
  expect(await start(t, code)).toEqual({ problem: "This room has closed. Open a new one." });
  expect(await rounds(t)).toEqual([]);
});

describe("in a room's last minutes", () => {
  const closes = START - 1000 + DAY;

  test("with under 5 left no new round starts", async () => {
    const { t, code } = await room(2);
    vi.setSystemTime(closes - 5 * MIN + 1);
    expect(await start(t, code)).toEqual({ problem: "This room closes in a few minutes. Open a new one." });
    expect(await rounds(t)).toEqual([]);
  });

  test("the last round that can start is over well before the room goes, however long it takes", async () => {
    const { t, code } = await room(2);
    vi.setSystemTime(closes - 5 * MIN);
    const { goAt } = good(await start(t, code));
    // Pressed again, it's still that round and no problem.
    await pass(t, 1000);
    expect(await start(t, code)).toEqual({ goAt });
    await at(t, 1000, goAt);
    await sent(t, code, 1); // and nothing ever reads it, so the round lasts as long as one can
    await at(t, 169_000, goAt);
    expect((await rounds(t))[0]).toMatchObject({ state: "running" });
    await at(t, 170_000, goAt);
    const [round] = await rounds(t);
    expect(round.state).toBe("revealed");
    expect(round.revealAt).toBeLessThan(closes - 2 * MIN);
  });
});

describe("uploads nobody claimed", () => {
  test("are deleted within an hour", async () => {
    const t = initTest();
    const storageId = await image(t);
    vi.setSystemTime(START + 49 * MIN);
    await uploads(t);
    expect(await fileExists(t, storageId)).toBe(true);
    vi.setSystemTime(START + 51 * MIN);
    await uploads(t);
    expect(await fileExists(t, storageId)).toBe(false);
  });

  test("are told apart from pictures a round holds, however many files there are", async () => {
    const { t, code } = await started(2);
    await at(t, 1000);
    const held = (await sent(t, code, 1)).storageId;
    const loose: Id<"_storage">[] = [];
    for (let i = 0; i < 250; i++) loose.push(await image(t));
    vi.setSystemTime(Date.now() + 2 * HOUR);
    await uploads(t);
    await drain(t);
    expect(await fileExists(t, held)).toBe(true);
    for (const id of loose) expect(await fileExists(t, id)).toBe(false);
  });
});

const count = (t: T) => t.run(async ctx => ({
  rooms: (await ctx.db.query("rooms").collect()).length,
  players: (await ctx.db.query("players").collect()).length,
  rounds: (await ctx.db.query("rounds").collect()).length,
  entries: (await ctx.db.query("entries").collect()).length,
  files: (await ctx.db.system.query("_storage").collect()).length,
}));
const EMPTY = { rooms: 0, players: 0, rounds: 0, entries: 0, files: 0 };

const holds = (t: T) => t.run(ctx => ctx.db.query("holds").collect());

/** A round in which two tries at A's pictures were paid for by jobs that were then lost. */
async function lostJobs() {
  const made = await started(2);
  const { t, code } = made;
  await at(t, 1000);
  const home = t.withRequestMetadata({ ip: "203.0.113.7" }) as unknown as T;
  for (const run of ["first", "second"]) { // and a retake in between
    const { entryId, attempt } = await sent(home, code, 1);
    await t.mutation(internal.budget.claim, { entryId, attempt, run });
  }
  expect((await holds(t)).map(hold => hold.address)).toEqual([expect.any(String), expect.any(String)]);
  return made;
}
/** Nothing left that names an address, and both tries paid for: by the day, and by the address. */
async function expectChargedAndGone(t: T) {
  expect(await holds(t)).toEqual([]);
  expect((await rows(t)).flatMap(row => row.address ?? [])).toEqual([]);
  expect((await t.run(ctx => ctx.db.query("spend").collect())).map(row => row.micros)).toEqual([40_000]);
}

describe("what a lost job held for an address", () => {
  test("goes when the round's data is wiped, and is charged", async () => {
    const { t, code } = await lostJobs();
    await typed(t, code, 2);
    await at(t, 171_000); // past the hard stop, so the round is revealed
    await pass(t, HOUR + MIN);
    await pictures(t);
    await expectChargedAndGone(t);
  });

  test("goes with the room, if the round was never wiped", async () => {
    const { t } = await lostJobs();
    vi.setSystemTime(START + DAY);
    await expired(t);
    expect(await count(t)).toEqual(EMPTY);
    await expectChargedAndGone(t);
  });
});

describe("rooms, 24 hours after they were opened", () => {
  test("are deleted with their people, rounds, prices and who was there", async () => {
    const { t, code, ids } = await started(2);
    await at(t, 1000);
    await typed(t, code, 1);
    await checked(t, code, 2);
    await t.mutation(api.presence.heartbeat, { code, playerKey: key(1), sessionId: "tab" });
    await t.run(ctx => ctx.db.insert("spend", { day: "2026-12-23", micros: 5 }));
    const roomId = (await t.run(ctx => ctx.db.query("rooms").first()))!._id;

    vi.setSystemTime(START + DAY - 2 * MIN);
    await expired(t);
    expect(await count(t)).toMatchObject({ rooms: 1, players: 2, rounds: 1, entries: 2 });

    vi.setSystemTime(START + DAY);
    await expired(t);
    await drain(t);
    expect(await count(t)).toEqual(EMPTY);
    expect(await t.run(ctx => presence.listRoom(ctx, roomId))).toEqual([]);
    expect(await t.run(ctx => presence.listUser(ctx, ids[0] as Id<"players">))).toEqual([]);
    expect(await t.run(ctx => ctx.db.query("spend").collect())).toHaveLength(1);
    expect(await t.query(api.rooms.view, { code, playerKey: key(1) })).toBeNull();
    expect(await t.mutation(api.presence.heartbeat, { code, playerKey: key(1), sessionId: "tab" })).toBeNull();
  });

  test("the largest a room can be goes in several runs, none of them too big", { timeout: 60_000 }, async () => {
    const { t } = await room(12, { transactionLimits: true });
    // Built a piece at a time: it takes many mutations to fill a room this far.
    const { roomId, playerIds } = await t.run(async ctx => {
      const { _id: roomId } = (await ctx.db.query("rooms").first())!;
      const playerIds = (await ctx.db.query("players").collect()).map(p => p._id);
      for (let n = 0; n < 12; n++) {
        await ctx.db.insert("players",
          { roomId, nickname: `R${n}`, keyHash: `r${n}`, device: "phone", tzOffsetMin: 0, removed: true });
      }
      return { roomId, playerIds };
    });
    for (let number = 1; number <= 50; number++) {
      await t.run(async ctx => {
        const roundId = await ctx.db.insert("rounds",
          { roomId, number, state: "revealed", playerIds, goAt: START, captureEndsAt: START, revealAt: START });
        for (const playerId of playerIds) {
          const storageId = await ctx.storage.store(new Blob(["x"]));
          await ctx.db.insert("entries", { roundId, playerId, attempt: 1, status: "out", storageId });
        }
      });
    }
    // As many open tabs as the heartbeat limit lets each person keep alive.
    for (const playerId of playerIds) {
      for (let tab = 0; tab < 170; tab += 10) {
        await t.run(async ctx => {
          for (let i = tab; i < tab + 10; i++) {
            await presence.heartbeat(ctx, roomId, playerId, `${playerId}:${i}`, 10_000);
          }
        });
      }
    }
    vi.setSystemTime(START + DAY);
    await expired(t);
    const after = await count(t);
    expect(after.rooms).toBe(1);
    expect(after.entries).toBeGreaterThan(0);
    expect(600 - after.entries).toBeLessThanOrEqual(500);
    await drain(t);
    expect(await count(t)).toEqual(EMPTY);
    expect(await t.run(ctx => presence.listRoom(ctx, roomId))).toEqual([]);
  });

  test("500 of them clear in batches of 50", { timeout: 60_000 }, async () => {
    const t = initTest({ transactionLimits: true });
    await t.run(async ctx => {
      for (let n = 0; n < 500; n++) {
        const roomId = await ctx.db.insert("rooms", {
          code: String(n).padStart(4, "0"), hostSince: START, isSample: false, expiresAt: START,
          target: { kind: "ride", app: "uber", appName: "Uber", pickup: "a", dropoff: "b", option: "UberX" },
        });
        await ctx.db.insert("players", { roomId, nickname: "P", keyHash: "k", device: "phone", tzOffsetMin: 0 });
      }
    });
    await expired(t);
    expect((await count(t)).rooms).toBe(450);
    for (let i = 0; i < 20; i++) await drain(t);
    expect(await count(t)).toEqual(EMPTY);
  });
});

test("counts kept against a network address are deleted after 25 hours", async () => {
  const t = initTest();
  const stored = () => t.run(async ctx => (await rateLimiter.getValue(ctx, "createRoomAddress", { key: "a" })).ts);
  await t.run(ctx => rateLimiter.limit(ctx, "createRoomAddress", { key: "a" }));
  vi.setSystemTime(START + 25 * HOUR - 1000);
  await t.mutation(internal.expiry.limits, {});
  expect(await stored()).not.toBe(0);
  vi.setSystemTime(START + 25 * HOUR + 1000);
  await t.mutation(internal.expiry.limits, {});
  expect(await stored()).toBe(0);
  // And counting starts again without trouble.
  expect((await t.run(ctx => rateLimiter.limit(ctx, "createRoomAddress", { key: "a" }))).ok).toBe(true);
});

test("every sweep runs every 10 minutes", () => {
  const jobs = Object.values(crons.crons).map(j => [j.name, j.schedule] as const).sort(([a], [b]) => a.localeCompare(b));
  const every = { type: "interval", minutes: 10 };
  expect(jobs).toEqual(
    ["cleanup:pictures", "cleanup:uploads", "demoReading:sweep", "expiry:limits", "expiry:rooms"].map(name => [name, every]));
});

test("nothing typed or read off a screen is ever handed to a scheduled function", async () => {
  const queued = vi.spyOn(Workpool.prototype, "enqueueAction");
  const { t, code } = await started(2);
  await at(t, 1000);
  await typed(t, code, 1, "₦7,777");
  const { entryId } = await checked(t, code, 2);
  await confirm(t, 2, entryId);
  await begin(t, code, 2);
  await pass(t, 2 * HOUR);
  await expired(t);
  const scheduled = await t.run(ctx => ctx.db.system.query("_scheduled_functions").collect());
  const args = [...scheduled.flatMap(s => s.args), ...queued.mock.calls.map(c => c[2])];
  expect(scheduled.some(s => s.name.startsWith("cleanup"))).toBe(true);
  expect(queued).toHaveBeenCalled();
  for (const one of args as Record<string, unknown>[]) {
    for (const name of Object.keys(one)) expect(["roundId", "entryId", "attempt", "at", "after", "cursor", "before"]).toContain(name);
  }
});
