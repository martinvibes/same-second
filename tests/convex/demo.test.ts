// One screenshot read with no room, through the real queue, with the AI itself stood in for.
import workpool from "@convex-dev/workpool/test";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import type { QueryCtx } from "../../convex/_generated/server";
import { rateLimiter } from "../../convex/limits";
import { sha256 } from "../../convex/players";
import { readScreenshot, ReadingFailed } from "../../convex/reader";
import { begin as beginRound, fakeClock, fileExists, finish as finishRound, good, hush, image, key, screen, started, at, START, view, type T } from "./game";
import { initTest } from "./setup";

vi.mock("../../convex/reader", async original => ({ ...await original(), readScreenshot: vi.fn<typeof readScreenshot>() }));
const broken = vi.hoisted(() => ({ ids: new Set<string>() })); // pictures that storage won't delete
vi.mock("../../convex/files", async original => {
  const real = await original<typeof import("../../convex/files")>();
  return {
    ...real,
    deletePicture: async (...[ctx, id]: Parameters<typeof real.deletePicture>) => {
      if (id && broken.ids.has(id)) throw new Error("secret words off a screen");
      return real.deletePicture(ctx, id);
    },
  };
});
const reader = vi.mocked(readScreenshot);
fakeClock({ queue: true });
let logged: () => string; // everything, the queue's own lines too
beforeEach(() => {
  reader.mockReset();
  broken.ids.clear();
  logged = hush();
});

const HOUR = 3_600_000;
const RAW = screen("₦9,800", { from: "Zanzibar Quay" });
const answers = (raw = RAW) => reader.mockResolvedValue({ raw, costUsd: 0.001 });
const TOO_MANY = { problem: "Too many screenshots for now. Try again in a few minutes." };
const IP = "203.0.113.7";
const fromAddress = (t: T, ip = IP) => t.withRequestMetadata({ ip }) as unknown as T;

const begin = (t: T, n = 1) => t.mutation(api.demo.begin, { playerKey: key(n) });
const finish = (t: T, demoId: Id<"demos">, storageId: Id<"_storage">, n = 1) =>
  t.mutation(api.demo.finish, { demoId, storageId, playerKey: key(n) });
const mine = (t: T, demoId: Id<"demos">, n = 1) => t.query(api.demo.mine, { demoId, playerKey: key(n) });
const demos = (t: T) => t.run(ctx => ctx.db.query("demos").collect());
const files = async (t: T) => (await t.run(ctx => ctx.db.system.query("_storage").collect())).length;
const spent = async (t: T) => (await t.run(ctx => ctx.db.query("spend").collect())).map(row => row.micros);
const spendAlready = (t: T, micros: number) => t.run(ctx => ctx.db.insert("spend", { day: "2026-12-23", micros }));

async function sent(t: T, n = 1, parts?: BlobPart[]) {
  const { demoId } = good(await begin(t, n));
  const storageId = await image(t, parts);
  good(await finish(t, demoId, storageId, n));
  return { demoId, storageId };
}
/** Until the queue is done with every picture sent. Under load that can take it longer than usual. */
const quiet = async (t: T) => {
  for (let i = 0; i < 3000; i++) {
    await vi.advanceTimersByTimeAsync(10);
    if (i >= 300 && !(await demos(t)).some(row => row.status === "reading")) return;
  }
};

test("a screenshot is read with no room, and its picture goes as soon as it has been", async () => {
  answers();
  const t = initTest();
  const { demoId, storageId } = await sent(t);
  expect(await mine(t, demoId)).toEqual({ status: "reading", raw: null });
  expect(await fileExists(t, storageId)).toBe(true);
  await quiet(t);
  expect(await mine(t, demoId)).toEqual({ status: "read", raw: RAW });
  expect(await fileExists(t, storageId)).toBe(false);
  expect(reader).toHaveBeenCalledExactlyOnceWith(expect.any(Uint8Array), "image/png");
  expect(await spent(t)).toEqual([1000]);
});

test("only the device that sent it can see the result, or finish it", async () => {
  answers();
  const t = initTest();
  const { demoId } = await sent(t);
  await quiet(t);
  expect(await mine(t, demoId, 2)).toBeNull();
  const other = good(await begin(t));
  const storageId = await image(t);
  expect(await finish(t, other.demoId, storageId, 2)).toHaveProperty("problem");
  expect(await mine(t, other.demoId)).toEqual({ status: "sending", raw: null });
});

test.each([
  ["not a price screen", () => void answers({ ...RAW, isPriceScreen: false }), "not_price", 1, [1000], ""],
  ["no service, both times", () => void reader.mockRejectedValue(new ReadingFailed(0.002, "service", 503)), "down", 2, [4000], "reading failed: service 503"],
  ["two slow readings", () => void reader.mockRejectedValue(new ReadingFailed(0.002, "timeout")), "unread", 2, [4000], "reading failed: timeout"],
  ["two unusable readings", () => void reader.mockRejectedValue(new ReadingFailed(0.002, "bad_reply")), "unread", 2, [4000], "reading failed: bad_reply"],
])("%s says so, and the picture goes", async (_, ai, status, calls, micros, line) => {
  ai();
  const t = initTest();
  const { demoId, storageId } = await sent(fromAddress(t));
  await quiet(t);
  expect(await mine(t, demoId)).toEqual({ status, raw: null });
  expect(reader).toHaveBeenCalledTimes(calls);
  expect(await fileExists(t, storageId)).toBe(false);
  expect((await demos(t))[0]).not.toHaveProperty("address");
  expect(await spent(t)).toEqual(micros);
  expect(logged()).toContain(line);
});

test("a failure and then a reading is a reading", async () => {
  answers();
  reader.mockRejectedValueOnce(new ReadingFailed(0.002, "timeout"));
  const t = initTest();
  const { demoId } = await sent(t);
  await quiet(t);
  expect(await mine(t, demoId)).toMatchObject({ status: "read" });
  expect(logged()).toContain("reading failed: timeout");
});

test("a file that only claims to be a picture never reaches the AI", async () => {
  answers();
  const t = initTest();
  const { demoId } = await sent(t, 1, ["<!DOCTYPE html>"]);
  await quiet(t);
  expect(await mine(t, demoId)).toEqual({ status: "not_price", raw: null });
  expect(reader).not.toHaveBeenCalled();
});

test("it spends from the same $5 a day as the rounds", async () => {
  answers();
  const t = initTest();
  await spendAlready(t, 4_990_000);
  const { demoId, storageId } = await sent(t);
  await quiet(t);
  expect(await mine(t, demoId)).toEqual({ status: "down", raw: null });
  expect(reader).not.toHaveBeenCalled();
  expect(await fileExists(t, storageId)).toBe(false);
});

test("and from the same $1 a day for its network address", async () => {
  answers();
  const t = initTest();
  // Leaves enough to hold for one try, and too little once that one has cost $0.001.
  await t.run(async ctx => rateLimiter.limit(ctx, "aiSpendAddress", { key: await sha256(IP), count: 980_000 }));
  const first = await sent(fromAddress(t));
  await quiet(t);
  const second = await sent(fromAddress(t));
  await quiet(t);
  expect(await mine(t, first.demoId)).toMatchObject({ status: "read" });
  expect(await mine(t, second.demoId)).toMatchObject({ status: "down" });
});

test.each([400, 413, 415, 422])("a picture the AI refuses with %i isn't tried again: it couldn't be read", async status => {
  reader.mockRejectedValue(new ReadingFailed(0.02, "service", status));
  const t = initTest();
  const { demoId, storageId } = await sent(t);
  await quiet(t);
  expect(await mine(t, demoId)).toEqual({ status: "unread", raw: null });
  expect(reader).toHaveBeenCalledTimes(1);
  expect(await fileExists(t, storageId)).toBe(false);
  expect(logged()).toContain(`picture refused: ${status}`);
});

test("a rush doesn't cost a second reading: losing a write conflict is tried again", async () => {
  answers();
  const t = initTest();
  const { demoId } = await sent(fromAddress(t));
  const limit = rateLimiter.limit.bind(rateLimiter);
  let conflicts = 2;
  vi.spyOn(rateLimiter, "limit").mockImplementation((...args) =>
    conflicts-- > 0 ? Promise.reject(new Error("Documents changed SECRET")) : limit(...args));
  await quiet(t);
  expect(await mine(t, demoId)).toMatchObject({ status: "read" });
  expect(reader).toHaveBeenCalledTimes(1);
  expect(await spent(t)).toEqual([1000]);
  expect(await t.run(ctx => ctx.db.query("holds").collect())).toEqual([]);
});

test("a try that died is charged what was held for it when its job ends", async () => {
  const t = initTest();
  const { demoId } = await sent(t);
  await t.mutation(internal.demoReading.claim, { demoId, run: "a" });
  await t.mutation(internal.demoReading.onRead,
    { workId: "w" as never, context: { demoId }, result: { kind: "failed", error: "gone" } });
  expect(await t.run(ctx => ctx.db.query("holds").collect())).toEqual([]);
  expect(await spent(t)).toEqual([20_000]);
});

test("forgetting a demo charges and clears what a lost job still held", async () => {
  const { Workpool } = await import("@convex-dev/workpool");
  vi.spyOn(Workpool.prototype, "enqueueAction").mockResolvedValue("held" as never);
  const t = initTest();
  const { demoId } = await sent(fromAddress(t));
  await t.mutation(internal.demoReading.claim, { demoId, run: "lost" });
  await hourPasses(t);
  expect(await demos(t)).toEqual([]);
  expect(await t.run(ctx => ctx.db.query("holds").collect())).toEqual([]);
  expect(await spent(t)).toEqual([20_000]);
  const left = await t.run(async ctx => rateLimiter.check(ctx, "aiSpendAddress",
    { key: await sha256(IP), count: 1_000_000 }));
  expect(left.ok).toBe(false);
});

test("a device gets 5, and then one more every 12 minutes", async () => {
  const t = initTest();
  for (let i = 0; i < 5; i++) good(await begin(t));
  expect(await begin(t)).toEqual(TOO_MANY);
  good(await begin(t, 2));
  vi.setSystemTime(START + HOUR / 5);
  good(await begin(t));
  expect(await begin(t)).toEqual(TOO_MANY);
});

test("one address gets 30, however many keys it makes up", async () => {
  const t = initTest();
  for (let n = 0; n < 30; n++) good(await begin(fromAddress(t), 100 + n));
  expect(await begin(fromAddress(t), 200)).toEqual(TOO_MANY);
  good(await begin(fromAddress(t, "203.0.113.8"), 200));
});

/** Runs what is scheduled for the hour's end. */
const hourPasses = async (t: T) => {
  await vi.advanceTimersByTimeAsync(HOUR);
  await t.finishInProgressScheduledFunctions();
};

test("an hour after it began everything is gone, even if the queue never got to the picture", async () => {
  const { Workpool } = await import("@convex-dev/workpool");
  vi.spyOn(Workpool.prototype, "enqueueAction").mockResolvedValue("held" as never);
  const t = initTest();
  const { demoId, storageId } = await sent(t);
  await vi.advanceTimersByTimeAsync(HOUR - 1000);
  expect(await fileExists(t, storageId)).toBe(true);
  await hourPasses(t);
  expect(await fileExists(t, storageId)).toBe(false);
  expect(await demos(t)).toEqual([]);
  expect(await mine(t, demoId)).toBeNull();
});

test("the text that was read goes within the hour too", async () => {
  answers();
  const t = initTest();
  await sent(t);
  await quiet(t);
  expect(JSON.stringify(await demos(t))).toContain("Zanzibar");
  await hourPasses(t);
  expect(await demos(t)).toEqual([]);
});

test("a picture that arrives after the hour is deleted and not read", async () => {
  answers();
  const t = initTest();
  const { demoId } = good(await begin(t));
  await hourPasses(t);
  const storageId = await image(t);
  expect(await finish(t, demoId, storageId)).toEqual({ problem: "That took too long. Send it again." });
  expect(await fileExists(t, storageId)).toBe(false);
  expect(reader).not.toHaveBeenCalled();
});

test.each([
  ["over 2 MB", [new Uint8Array(2 * 1024 * 1024 + 1)], "image/png", "That picture is too big."],
  ["not a picture type", ["hello"], "text/html", "Send a screenshot as a picture."],
])("a file %s is refused and deleted", async (_, parts, type, problem) => {
  const t = initTest();
  const { demoId } = good(await begin(t));
  expect(await finish(t, demoId, await image(t, parts, type))).toEqual({ problem });
  expect(await files(t)).toBe(0);
  expect(await demos(t)).toEqual([]);
});

describe("when something is missed", () => {
  const MIN = 60_000;
  const uploads = (t: T) => t.mutation(internal.cleanup.uploads, {});
  const sweep = (t: T) => t.mutation(internal.demoReading.sweep, {});
  /** Moves the clock without running anything that was scheduled for it. */
  const later = (ms: number) => vi.setSystemTime(START + ms);
  async function held(t: T, n = 1) {
    const { Workpool } = await import("@convex-dev/workpool");
    vi.spyOn(Workpool.prototype, "enqueueAction").mockResolvedValue("held" as never);
    return sent(t, n);
  }

  test("a page closed between the upload and the end leaves no picture behind", async () => {
    const t = initTest();
    good(await begin(t));
    const storageId = await image(t); // and `finish` never comes
    later(49 * MIN);
    await uploads(t);
    expect(await fileExists(t, storageId)).toBe(true);
    later(51 * MIN);
    await uploads(t);
    expect(await files(t)).toBe(0);
  });

  test("a picture still in the queue isn't taken for one nobody claimed", async () => {
    const t = initTest();
    const { storageId } = await held(t);
    later(55 * MIN);
    await uploads(t);
    expect(await fileExists(t, storageId)).toBe(true);
  });

  test("the sweep deletes what is over an hour old, with its picture, and nothing newer", async () => {
    const t = initTest();
    const { storageId } = await held(t);
    later(30 * MIN);
    const newer = await held(t, 2);
    later(HOUR - MIN);
    await sweep(t);
    expect(await demos(t)).toHaveLength(2);
    later(HOUR + MIN);
    await sweep(t);
    expect((await demos(t)).map(row => row._id)).toEqual([newer.demoId]);
    expect(await fileExists(t, storageId)).toBe(false);
    expect(await fileExists(t, newer.storageId)).toBe(true);
  });

  test("it gets through more than one batch, and past any it can't delete", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const t = initTest();
    const ids = await t.run(ctx => Promise.all(Array.from({ length: 250 }, () =>
      ctx.db.insert("demos", { keyHash: "k", status: "sending" }))));
    // 110 pictures that storage won't delete, which is more than one batch.
    const stuck = ids.slice(0, 110);
    broken.ids = new Set(await t.run(ctx => Promise.all(stuck.map(async id => {
      const storageId = await ctx.storage.store(new Blob(["x"]));
      await ctx.db.patch("demos", id, { storageId });
      return storageId;
    }))));
    later(HOUR + MIN);
    await sweep(t);
    for (let i = 0; i < 20; i++) {
      vi.advanceTimersByTime(1);
      await t.finishInProgressScheduledFunctions();
    }
    expect((await demos(t)).map(row => row._id)).toEqual(stuck);
    expect(logged).toHaveBeenCalledTimes(110);
    expect(JSON.stringify(logged.mock.calls)).not.toContain("secret");
  });
});

test("30 of them waiting don't hold up a round", async () => {
  const waiting: (() => void)[] = [];
  reader.mockImplementation(() => new Promise(done => {
    waiting.push(() => done({ raw: RAW, costUsd: 0.001 }));
  }));
  const { t, code } = await started();
  await at(t, 1000);
  for (let n = 10; n < 40; n++) await sent(t, n);
  const soon = async (done: () => unknown) => {
    for (let i = 0; i < 300 && !(await done()); i++) await vi.advanceTimersByTimeAsync(10);
  };
  await soon(() => reader.mock.calls.length >= 3);
  for (let i = 0; i < 50; i++) await vi.advanceTimersByTimeAsync(10);
  expect(reader).toHaveBeenCalledTimes(3); // and no more at once

  reader.mockResolvedValue({ raw: RAW, costUsd: 0.001 });
  const { entryId, attempt } = good(await beginRound(t, code, 1));
  good(await finishRound(t, 1, entryId, attempt, await image(t)));
  const mineNow = async () => (await view(t, code, 1)).round!.mine!.status;
  await soon(async () => await mineNow() !== "reading");
  expect(await mineNow()).toBe("check");
  for (const answer of waiting) answer();
  await quiet(t);
}, 30_000);

test("a round can't take a picture that was sent here either", async () => {
  answers();
  const { t, code } = await started();
  await at(t, 1000);
  const demo = await sent(t, 3);
  const { entryId, attempt } = good(await beginRound(t, code, 1));
  expect(await finishRound(t, 1, entryId, attempt, demo.storageId)).toEqual({ problem: "That picture was already sent." });
  expect(await fileExists(t, demo.storageId)).toBe(true);
});

test("someone else's picture can't be named to have it read out, or deleted", async () => {
  answers();
  const { t, code } = await started();
  await at(t, 1000);
  const { entryId, attempt } = good(await beginRound(t, code, 1));
  const theirs = await image(t);
  good(await finishRound(t, 1, entryId, attempt, theirs));
  const demo = await sent(t, 2);
  for (const storageId of [theirs, demo.storageId]) {
    const { demoId } = good(await begin(t, 3));
    expect(await finish(t, demoId, storageId, 3)).toEqual({ problem: "That picture was already sent." });
    expect(await fileExists(t, storageId)).toBe(true);
  }
});

// Not in convex-test's types, though it's there.
type Inside = { runInComponent: (path: string, look: (ctx: QueryCtx) => Promise<unknown>) => Promise<unknown> };

test("nothing scheduled or queued holds the address, the key or what was read", async () => {
  answers();
  const t = initTest();
  const { demoId } = await sent(fromAddress(t));
  expect((await demos(t))[0]).toMatchObject({ address: await sha256(IP) }); // on the row, while it waits
  await quiet(t);
  const kept = [await t.run(ctx => ctx.db.system.query("_scheduled_functions").collect())] as unknown[];
  for (const [path, tables] of [["demoReaders", Object.keys(workpool.schema.tables)], ["demoReaders/batchWorker", []]] as const) {
    kept.push(await (t as unknown as Inside).runInComponent(path, async ctx => [
      await ctx.db.system.query("_scheduled_functions").collect(),
      ...await Promise.all(tables.map(table => ctx.db.query(table as never).collect())),
    ]));
  }
  const text = JSON.stringify(kept, (_, value) => typeof value === "bigint" ? String(value) : value);
  expect(text).toContain(demoId); // it really did look where the arguments are
  for (const secret of [await sha256(IP), await sha256(key(1)), key(1), "Zanzibar"]) expect(text).not.toContain(secret);
});
