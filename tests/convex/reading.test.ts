// A sent picture is read by the AI: through the real queue, with the AI itself stood in for.
import { Workpool } from "@convex-dev/workpool";
import workpool from "@convex-dev/workpool/test";
import { beforeEach, expect, test, vi } from "vitest";
import { internal } from "../../convex/_generated/api";
import { jobName } from "../../convex/budget";
import { rateLimiter } from "../../convex/limits";
import { sha256 } from "../../convex/players";
import { readScreenshot, ReadingFailed } from "../../convex/reader";
import { showReading } from "../../convex/show";
import type { Id } from "../../convex/_generated/dataModel";
import type { QueryCtx } from "../../convex/_generated/server";
import type { RawReading } from "../../shared/types";
import {
  at, begin, confirm, fakeClock, fileExists, finish, GO, good, hush, image, rows, screen, sent, start, started, typed, until, view,
  type T,
} from "./game";

vi.mock("../../convex/reader", async original => ({ ...await original(), readScreenshot: vi.fn<typeof readScreenshot>() }));
// The real thing, unless a test makes saving fail.
vi.mock("../../convex/show", async original => {
  const real = await original<typeof import("../../convex/show")>();
  return { ...real, showReading: vi.fn<typeof showReading>(real.showReading) };
});
const reader = vi.mocked(readScreenshot);
fakeClock({ queue: true });
let logged: () => string; // everything, the queue's own lines too
beforeEach(() => {
  reader.mockReset();
  logged = hush();
});

const RAW = screen("₦9,800", { from: "Rawfrom Lane" });
const answers = (raw: RawReading = RAW, costUsd = 0.001) => reader.mockResolvedValue({ raw, costUsd });
const broken = (costUsd = 0.002) => new ReadingFailed(costUsd, "service", 503);
/** An AI that hasn't answered yet, and the way to make it. */
function slow() {
  let answer!: (raw?: RawReading) => void;
  reader.mockReturnValue(new Promise(done => {
    answer = (raw = RAW) => done({ raw, costUsd: 0.001 });
  }));
  return (raw?: RawReading) => answer(raw);
}

const mine = async (t: T, code: string, n = 1) => (await view(t, code, n)).round!.mine!;
const outcome = async (t: T, code: string, n = 1) => {
  await until(async () => (await mine(t, code, n)).status !== "reading");
  return mine(t, code, n);
};
/** Lets whatever is still queued run out, so nothing is left to change. */
const quiet = async () => {
  for (let i = 0; i < 300; i++) await vi.advanceTimersByTimeAsync(10);
};
const spent = async (t: T) => (await t.run(ctx => ctx.db.query("spend").collect())).map(s => [s.day, s.micros]);
const total = (micros: number) => [["2026-12-23", micros]];
const spendAlready = (t: T, micros: number) => t.run(ctx => ctx.db.insert("spend", { day: "2026-12-23", micros }));

async function round(count = 2) {
  const made = await started(count);
  await at(made.t, 1000);
  return made;
}

test("a sent picture is read, and only its owner sees what was read", async () => {
  answers();
  const { t, code } = await round();
  await sent(t, code, 1);
  expect(await outcome(t, code)).toMatchObject({ status: "check", aiDown: false, raw: { from: "Rawfrom Lane" } });
  expect(reader).toHaveBeenCalledWith(expect.any(Uint8Array), "image/png");
  const other = await view(t, code, 2);
  expect(other.round!.mine).toBeNull();
  expect(JSON.stringify(other)).not.toContain("Rawfrom");
  expect(await spent(t)).toEqual(total(1000));
});

type Made = Awaited<ReturnType<typeof round>>;
const HTML = "<!DOCTYPE html><script>alert(1)</script>";
const RESULTS = {
  "a price screen": { ai: () => void answers(), calls: 1, micros: 1000 },
  "not a price screen": { ai: () => void answers({ ...RAW, isPriceScreen: false }), calls: 1, micros: 1000 },
  "not a picture": { ai: () => void answers(), calls: 0, micros: 0 },
  "a failure both times": { ai: () => void reader.mockRejectedValue(broken()), calls: 2, micros: 4000 },
  "over budget": { ai: () => void answers(), calls: 0, micros: 4_990_000 },
};
const sendAs = async (made: Made, kind: keyof typeof RESULTS) => {
  if (kind === "over budget") await spendAlready(made.t, 4_990_000);
  const [t, code] = [fromAddress(made.t), made.code];
  if (kind !== "not a picture") return sent(t, code, 1);
  const { entryId, attempt } = good(await begin(t, code, 1));
  const storageId = await image(t, [HTML]); // an HTML file, sent as shot.png
  good(await finish(t, 1, entryId, attempt, storageId));
  return { entryId, attempt, storageId };
};
const retake = { status: "retake", why: null, aiDown: false, raw: null };
const out = { status: "out", why: "unreadable", aiDown: false, raw: null };
const down = { status: "check", aiDown: true, raw: null };

test.each([
  ["a price screen", "open", { status: "check", aiDown: false, raw: RAW }],
  ["a price screen", "closed", { status: "check", aiDown: false, raw: RAW }],
  ["not a price screen", "open", retake],
  ["not a price screen", "closed", out],
  ["not a picture", "open", retake],
  ["not a picture", "closed", out],
  ["a failure both times", "open", down],
  ["a failure both times", "closed", down],
  ["over budget", "open", down],
  ["over budget", "closed", down],
] as const)("%s, with capture %s", async (kind, capture, expected) => {
  RESULTS[kind].ai();
  const made = await round();
  await sendAs(made, kind);
  if (capture === "closed") vi.setSystemTime(GO + 95_000);
  expect(await outcome(made.t, made.code)).toMatchObject(expected);
  await quiet();
  expect(reader).toHaveBeenCalledTimes(RESULTS[kind].calls);
  expect(await spent(made.t)).toEqual(total(RESULTS[kind].micros));
  expect(await addresses(made.t)).toEqual([]); // forgotten once the reading is over
  expect(logged().includes("reading failed: service 503")).toBe(kind === "a failure both times");
});

test("the last one turned away after capture closes reveals the round", async () => {
  answers({ ...RAW, isPriceScreen: false });
  const { t, code } = await round();
  good(await typed(t, code, 2));
  await sent(t, code, 1);
  vi.setSystemTime(GO + 95_000);
  await outcome(t, code);
  expect((await view(t, code, 1)).round).toMatchObject({ state: "revealed" });
});

test("with the AI down, the price can be typed at the check step", async () => {
  reader.mockRejectedValue(broken());
  const { t, code } = await round();
  const a = await sent(t, code, 1);
  await outcome(t, code);
  good(await confirm(t, 1, a.entryId, { priceText: "₦9,800", option: "UberX" }));
  expect(await mine(t, code)).toMatchObject({ status: "locked", entry: { typed: true } });
  expect(logged()).toContain("reading failed: service 503");
});

test("a failure and then a reading: both are paid for, once each", async () => {
  answers(RAW, 0.003);
  reader.mockRejectedValueOnce(broken());
  const { t, code } = await round();
  await sent(t, code, 1);
  expect(await outcome(t, code)).toMatchObject({ status: "check", aiDown: false });
  expect(reader).toHaveBeenCalledTimes(2);
  expect(await spent(t)).toEqual(total(5000));
  expect(logged()).toContain("reading failed: service 503");
});

test("$0.02 is held while the AI is being asked, and replaced by the real cost", async () => {
  const answer = slow();
  const { t, code } = await round();
  await sent(t, code, 1);
  await until(() => reader.mock.calls.length);
  expect(await spent(t)).toEqual(total(20_000));
  answer();
  await outcome(t, code);
  expect(await spent(t)).toEqual(total(1000));
});

test("the last $0.02 of the day can be used, and nothing past it", async () => {
  answers(RAW, 0.02);
  const { t, code } = await round();
  await spendAlready(t, 4_980_000);
  await sent(t, code, 1);
  expect(await outcome(t, code)).toMatchObject({ aiDown: false });
  await sent(t, code, 2);
  expect(await outcome(t, code, 2)).toMatchObject({ aiDown: true });
  expect(await spent(t)).toEqual(total(5_000_000));
});

test("12 pictures at once are all read and all counted", async () => {
  answers();
  const { t, code } = await round(12);
  const all = Array.from({ length: 12 }, (_, i) => i + 1);
  for (const n of all) await sent(t, code, n);
  await until(async () => (await rows(t)).every(row => row.status === "check"));
  expect(reader).toHaveBeenCalledTimes(12);
  expect(await spent(t)).toEqual(total(12_000));
});

test("a retake while the first is being read: the late reading changes nothing, and is paid for", async () => {
  const answer = slow();
  const { t, code } = await round();
  const first = await sent(t, code, 1);
  await until(() => reader.mock.calls.length);
  good(await begin(t, code, 1));
  answer();
  await quiet();
  expect(await mine(t, code)).toMatchObject({ status: "sending", attempt: 2, raw: null, confirmBy: null });
  expect(await fileExists(t, first.storageId)).toBe(false);
  expect(await spent(t)).toEqual(total(1000));
});

test("a picture replaced before its turn costs nothing", async () => {
  answers();
  const { t, code } = await round();
  await sent(t, code, 1);
  good(await begin(t, code, 1));
  await quiet();
  expect(reader).not.toHaveBeenCalled();
  expect(await spent(t)).toEqual([]);
});

test("only the newest picture is paid for, and none once the price is typed", async () => {
  answers();
  const { t, code } = await round();
  await sent(t, code, 1);
  await sent(t, code, 1); // before the first one's turn
  await sent(t, code, 2);
  good(await typed(t, code, 2));
  await quiet();
  expect(reader).toHaveBeenCalledTimes(1);
  expect(await spent(t)).toEqual(total(1000));
});

test("typing while being read locks the price, and the late reading changes nothing", async () => {
  const answer = slow();
  const { t, code } = await round();
  await sent(t, code, 1);
  await until(() => reader.mock.calls.length);
  good(await typed(t, code, 1, "₦5,000"));
  answer();
  await quiet();
  expect(await mine(t, code)).toMatchObject({ status: "locked", raw: null, entry: { amountMinor: 500_000 } });
});

test("an AI that never answers doesn't hold the round past the hard stop", async () => {
  const answer = slow();
  const { t, code } = await round();
  await sent(t, code, 1);
  good(await typed(t, code, 2));
  await until(() => reader.mock.calls.length);
  await vi.advanceTimersByTimeAsync(GO + 171_000 - Date.now());
  expect((await view(t, code, 1)).round).toMatchObject({ state: "revealed" });
  expect(await mine(t, code)).toMatchObject({ status: "out", why: "unreadable" });
  answer(); // too late
  await quiet();
  expect(await mine(t, code)).toMatchObject({ status: "out", raw: null });
});

test("a reading that arrives after the next round has started changes nothing", async () => {
  const answer = slow();
  const { t, code } = await round();
  await sent(t, code, 1);
  good(await typed(t, code, 2));
  await until(() => reader.mock.calls.length);
  vi.setSystemTime(GO + 175_000);
  good(await start(t, code)); // puts the overdue round out
  vi.setSystemTime(GO + 180_000);
  good(await start(t, code));
  answer();
  await quiet();
  expect((await view(t, code, 1)).round).toMatchObject({ number: 2, state: "running", mine: null });
  expect((await rows(t)).find(row => row.status === "out")).toMatchObject({ why: "unreadable" });
});

test("no second try once the round is over", async () => {
  reader.mockImplementation(async () => {
    vi.setSystemTime(GO + 171_000);
    throw broken();
  });
  const { t, code } = await round();
  await sent(t, code, 1);
  await quiet();
  expect(reader).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(170_000); // the hard stop's own run
  expect(await mine(t, code)).toMatchObject({ status: "out", why: "unreadable" });
  expect(logged()).toContain("reading failed: service 503");
});

test("nothing the AI or the service said is logged when it fails", async () => {
  reader.mockRejectedValueOnce(broken()).mockRejectedValueOnce(new Error("SECRET reply"));
  const { t, code } = await round();
  await sent(t, code, 1);
  await outcome(t, code);
  expect(logged()).toContain("reading failed: service 503");
  expect(logged()).not.toContain("SECRET");
});

test("B is told nothing of a reading that came through the queue, or that A's AI was down", async () => {
  answers(screen("₦9,800", { from: "Rawfrom Lane", labels: ["Busier than A-label"] }));
  reader.mockRejectedValueOnce(broken()).mockRejectedValueOnce(broken());
  const { t, code } = await round(3);
  await sent(t, code, 1);
  await outcome(t, code);
  const theirs = async () => JSON.stringify((await view(t, code, 2)).round);
  expect(await theirs()).not.toContain("aiDown");
  await sent(t, code, 1); // and now it is read
  await outcome(t, code);
  for (const secret of ["9,800", "Rawfrom", "A-label"]) expect(await theirs()).not.toContain(secret);
  expect(logged()).toContain("reading failed: service 503");
});

test("a player's 7th picture in a minute is refused", async () => {
  answers();
  const { t, code } = await round();
  for (let i = 0; i < 6; i++) good(await begin(t, code, 1));
  expect(await begin(t, code, 1)).toEqual({ problem: "Slow down. Try again in a moment." });
  expect(await mine(t, code)).toMatchObject({ attempt: 6 });
  good(await begin(t, code, 2)); // nobody else is held up
  vi.setSystemTime(Date.now() + 11_000);
  good(await begin(t, code, 1));
});

const IP = "203.0.113.7";
const fromAddress = (t: T) => t.withRequestMetadata({ ip: IP }) as unknown as T;

// The limit on an address is what it spends.
const DOLLAR = 1_000_000;
const bucket = async () => ({ key: await sha256(IP) });
const addressHas = async (t: T) =>
  Math.round((await t.run(async ctx => rateLimiter.getValue(ctx, "aiSpendAddress", await bucket()))).value);
const leaveAddress = (t: T, micros: number) => t.run(async ctx =>
  rateLimiter.limit(ctx, "aiSpendAddress", { ...await bucket(), count: DOLLAR - micros }));
const holds = (t: T) => t.run(ctx => ctx.db.query("holds").collect());

test.each([[20_000, false], [19_999, true]])("with %i millionths left for its address, aiDown is %s", async (left, aiDown) => {
  answers();
  const { t, code } = await round();
  await leaveAddress(t, left);
  await sent(fromAddress(t), code, 1);
  expect(await outcome(t, code)).toMatchObject({ status: "check", aiDown });
  expect(reader).toHaveBeenCalledTimes(aiDown ? 0 : 1);
  expect(await spent(t)).toEqual(aiDown ? [] : total(1000));
  // Without an address there's no such limit.
  await sent(t, code, 2);
  expect(await outcome(t, code, 2)).toMatchObject({ aiDown: false });
});

test("the real cost comes out of the address's dollar, even if that leaves it owing", async () => {
  answers(RAW, 0.05);
  const { t, code } = await round();
  await leaveAddress(t, 20_000);
  await sent(fromAddress(t), code, 1);
  expect(await outcome(t, code)).toMatchObject({ aiDown: false });
  expect(await addressHas(t)).toBe(-30_000);
});

test("an address refills $1 a day, and no more", async () => {
  const { t } = await round();
  await leaveAddress(t, 0);
  const has = async (count: number) => (await t.run(async ctx =>
    rateLimiter.check(ctx, "aiSpendAddress", { ...await bucket(), count }))).ok;
  vi.setSystemTime(Date.now() + 12 * 60 * 60 * 1000);
  expect([await has(499_000), await has(501_000)]).toEqual([true, false]);
  vi.setSystemTime(Date.now() + 48 * 60 * 60 * 1000);
  await leaveAddress(t, 0); // takes $1, which empties it only if it never held more
  expect(await has(1)).toBe(false);
});

test("files that fail use up their own address's money, not everyone's", async () => {
  reader.mockRejectedValue(broken(0.02));
  const { t, code } = await round();
  await leaveAddress(t, 40_000);
  for (let i = 0; i < 3; i++) {
    await sent(fromAddress(t), code, 1);
    await outcome(t, code);
  }
  expect(reader).toHaveBeenCalledTimes(2);
  expect(await spent(t)).toEqual(total(40_000));
  answers();
  await sent(t.withRequestMetadata({ ip: "198.51.100.9" }) as unknown as T, code, 2);
  expect(await outcome(t, code, 2)).toMatchObject({ aiDown: false });
});

test.each([400, 413, 415, 422].flatMap(status => [[status, "open"], [status, "closed"]] as const))(
  "a picture the service refuses with %i isn't tried again, and is typed, with capture %s", async (status, capture) => {
    reader.mockRejectedValue(new ReadingFailed(0.02, "service", status));
    const { t, code } = await round();
    const { entryId } = await sent(t, code, 1);
    if (capture === "closed") vi.setSystemTime(GO + 95_000);
    expect(await outcome(t, code)).toMatchObject({ status: "check", aiDown: true, raw: null, why: null });
    await quiet();
    expect(reader).toHaveBeenCalledTimes(1);
    expect(await spent(t)).toEqual(total(20_000));
    expect(logged()).toContain(`picture refused: ${status}`);
    good(await confirm(t, 1, entryId, { priceText: "₦9,800", option: "UberX" }));
    expect(await mine(t, code)).toMatchObject({ status: "locked", entry: { typed: true } });
  });

test.each([
  ["service", 401], ["service", 404], ["service", 429], ["service", 500], ["service", null],
  ["timeout", null], ["bad_reply", null],
] as const)("a %s failure with status %s is tried twice", async (reason, status) => {
  reader.mockRejectedValue(new ReadingFailed(0.001, reason, status));
  const { t, code } = await round();
  await sent(t, code, 1);
  expect(await outcome(t, code)).toMatchObject({ status: "check", aiDown: true });
  expect(reader).toHaveBeenCalledTimes(2);
  expect(logged()).toContain(`reading failed: ${reason} ${status ?? ""}`);
});

const conflict = () => new Error("Documents changed while this mutation was being run SECRET");
/** Makes a step's mutation fail the first `times` times, as when it loses every write conflict. */
function failing(step: "claim" | "save" | "settle", times: number) {
  let left = times;
  const check = rateLimiter.check.bind(rateLimiter), limit = rateLimiter.limit.bind(rateLimiter);
  if (step === "claim") {
    vi.spyOn(rateLimiter, "check").mockImplementation((...args) =>
      left-- > 0 ? Promise.reject(conflict()) : check(...args));
  } else if (step === "settle") {
    vi.spyOn(rateLimiter, "limit").mockImplementation((ctx, name, ...rest) =>
      name === "aiSpendAddress" && left-- > 0 ? Promise.reject(conflict()) : limit(ctx, name, ...rest));
  } else {
    for (; left > 0; left--) vi.mocked(showReading).mockRejectedValueOnce(conflict());
  }
}

test.each(["claim", "save", "settle"] as const)(
  "a %s that fails twice is tried again: the AI is asked once and paid once", async step => {
      answers();
    const { t, code } = await round();
    failing(step, 2);
    await sent(fromAddress(t), code, 1);
    expect(await outcome(t, code)).toMatchObject({ status: "check", aiDown: false });
    await quiet();
    expect(reader).toHaveBeenCalledTimes(1);
    expect(await spent(t)).toEqual(total(1000));
    expect(await addressHas(t)).toBe(DOLLAR - 1000);
    expect(await holds(t)).toEqual([]);
    expect(logged()).not.toContain("SECRET");
  });

test("a cost that can't be saved is said in one fixed line, and the $0.02 stays counted", async () => {
  answers();
  const { t, code } = await round();
  failing("settle", 4); // every try of the job's own, but not the clean-up when it ends
  await sent(fromAddress(t), code, 1);
  expect(await outcome(t, code)).toMatchObject({ status: "check", aiDown: false });
  await quiet();
  expect(logged()).toContain("the AI's cost wasn't saved");
  expect(logged()).not.toContain("SECRET");
  expect(await spent(t)).toEqual(total(20_000));
  expect(await addressHas(t)).toBe(DOLLAR - 20_000);
  expect(await holds(t)).toEqual([]);
});

test.each([
  ["fetch", (): void => void vi.spyOn(Blob.prototype, "arrayBuffer").mockRejectedValue(conflict())],
  ["other", (): void => failing("claim", Infinity)],
] as const)("a job that fails at %s says so, and no more", async (step, breakIt) => {
  answers();
  const { t, code } = await round();
  await sent(fromAddress(t), code, 1);
  breakIt(); // before the job's turn
  expect(await outcome(t, code)).toMatchObject({ status: "check", aiDown: true });
  expect(logged()).toContain(`reading failed: ${step}`);
  expect(logged()).not.toContain("SECRET");
});

test("asking twice for the same try holds the money once, and settling twice charges once", async () => {
  vi.spyOn(Workpool.prototype, "enqueueAction").mockResolvedValue("held" as never);
  const { t, code } = await round();
  const { entryId, attempt } = await sent(fromAddress(t), code, 1);
  const claim = (run: string) => t.mutation(internal.budget.claim, { entryId, attempt, run });
  const first = await claim("a");
  expect(first).toMatchObject({ kind: "go" });
  expect(await claim("a")).toEqual(first);
  expect(await spent(t)).toEqual(total(20_000));
  const settle = () => t.mutation(internal.budget.settleCost, { job: jobName({ entryId, attempt }), run: "a", costUsd: 0.001 });
  await settle();
  await settle();
  expect(await spent(t)).toEqual(total(1000));
  expect(await addressHas(t)).toBe(DOLLAR - 1000);
  await claim("b"); // the next try pays for itself
  expect(await spent(t)).toEqual(total(21_000));
});

test("a try that died is charged what was held when its job ends, and forgotten", async () => {
  vi.spyOn(Workpool.prototype, "enqueueAction").mockResolvedValue("held" as never);
  const { t, code } = await round();
  const { entryId, attempt } = await sent(fromAddress(t), code, 1);
  await t.mutation(internal.budget.claim, { entryId, attempt, run: "a" });
  await ended(t, { entryId, attempt }, { kind: "failed", error: "gone" });
  expect(await holds(t)).toEqual([]);
  expect(await spent(t)).toEqual(total(20_000));
  expect(await addressHas(t)).toBe(DOLLAR - 20_000);
});

test("a try that ends after midnight is settled on the day its money was held", async () => {
  const answer = slow();
  const { t, code } = await round();
  await sent(t, code, 1);
  await until(() => reader.mock.calls.length);
  vi.setSystemTime(Date.parse("2026-12-24T00:00:01Z"));
  answer();
  await quiet();
  expect(await spent(t)).toEqual(total(1000));
});

const BIG = new Uint8Array(2 * 1024 * 1024 + 1);
test.each([
  ["over 2 MB", [BIG], "image/png", "That picture is too big."],
  ["not a picture type", ["hello"], "text/html", "Send a screenshot as a picture."],
  ["of no type", ["hello"], "", "Send a screenshot as a picture."],
])("a file %s is refused and deleted, and they can try again", async (_, parts, type, problem) => {
  const { t, code } = await round();
  const { entryId, attempt } = good(await begin(t, code, 1));
  const storageId = await image(t, parts, type);
  expect(await finish(t, 1, entryId, attempt, storageId)).toEqual({ problem });
  expect(await fileExists(t, storageId)).toBe(false);
  expect(await mine(t, code)).toMatchObject({ status: "retake" });
  answers();
  await sent(t, code, 1);
  expect(await outcome(t, code)).toMatchObject({ status: "check" });
  expect(reader).toHaveBeenCalledTimes(1);
});

test("a refused file after capture closes puts its sender out", async () => {
  const { t, code } = await round();
  good(await typed(t, code, 2));
  const { entryId, attempt } = good(await begin(t, code, 1));
  vi.setSystemTime(GO + 95_000);
  const storageId = await image(t, ["x"], "text/html");
  expect(await finish(t, 1, entryId, attempt, storageId)).toHaveProperty("problem");
  expect((await view(t, code, 1)).round).toMatchObject({ state: "revealed", mine: { status: "out", why: "unreadable" } });
});

const addresses = async (t: T) => (await rows(t)).flatMap(row => row.address ?? []);

// Not in convex-test's types, though it's there.
type Inside = { runInComponent: (path: string, look: (ctx: QueryCtx) => Promise<unknown>) => Promise<unknown> };

/** Everything the queue has stored or scheduled, which Convex can keep for days. */
async function queued(t: T) {
  const app = await t.run(ctx => ctx.db.system.query("_scheduled_functions").collect());
  const inside = [];
  for (const [path, tables] of [["workpool", Object.keys(workpool.schema.tables)], ["workpool/batchWorker", []]] as const) {
    inside.push(await (t as unknown as Inside).runInComponent(path, async ctx => [
      await ctx.db.system.query("_scheduled_functions").collect(),
      ...await Promise.all(tables.map(table => ctx.db.query(table as never).collect())),
    ]));
  }
  return JSON.stringify([app, inside], (_, value) => typeof value === "bigint" ? String(value) : value);
}

test("nothing the queue schedules or stores holds the address or what was read", async () => {
  answers(screen("₦9,800", { from: "Zanzibar Quay" }));
  const { t, code } = await round();
  const a = await sent(fromAddress(t), code, 1);
  expect(await addresses(t)).toEqual([await sha256(IP)]); // on the row, while it waits
  expect(await outcome(t, code)).toMatchObject({ status: "check", raw: { from: "Zanzibar Quay" } });
  await quiet();
  const kept = await queued(t);
  expect(kept).toContain(a.entryId); // it really did look where the job's arguments are
  expect(kept).not.toContain(await sha256(IP));
  expect(kept).not.toContain("Zanzibar");
  expect(await addresses(t)).toEqual([]);
  expect(await t.run(ctx => ctx.db.query("holds").collect())).toEqual([]);
});

test("the job is given only its entry and attempt, and gives back only what kind of answer it got", async () => {
  answers(screen("₦9,800", { from: "Zanzibar Quay" }));
  const queue = vi.spyOn(Workpool.prototype, "enqueueAction").mockResolvedValue("held" as never);
  const { t, code } = await round();
  const { entryId, attempt } = await sent(fromAddress(t), code, 1);
  expect(queue.mock.calls[0][2]).toEqual({ entryId, attempt });
  expect(await t.action(internal.reading.read, { entryId, attempt })).toEqual({ kind: "read" });
  expect(await mine(t, code)).toMatchObject({ status: "check", raw: { from: "Zanzibar Quay" } });
});

const ended = (t: T, context: { entryId: Id<"entries">; attempt: number }, result: object) =>
  t.mutation(internal.reading.onRead, { workId: "w" as never, context, result: result as never });

test("a job that ends badly after its reading was saved changes nothing", async () => {
  answers();
  const { t, code } = await round();
  const { entryId, attempt } = await sent(t, code, 1);
  const read = await outcome(t, code);
  await ended(t, { entryId, attempt }, { kind: "failed", error: "lost" });
  expect(await mine(t, code)).toEqual(read);
});

test("an older job ending doesn't forget the newer picture's address", async () => {
  vi.spyOn(Workpool.prototype, "enqueueAction").mockResolvedValue("held" as never);
  const { t, code } = await round();
  const first = await sent(fromAddress(t), code, 1);
  await sent(fromAddress(t), code, 1);
  await ended(t, { entryId: first.entryId, attempt: first.attempt }, { kind: "success", returnValue: { kind: "stop" } });
  expect(await addresses(t)).toEqual([await sha256(IP)]);
});

test("if a reading can't be saved it is tried once more, paid for, and left out of the logs", async () => {
  answers({ ...RAW, isPriceScreen: "SECRET" as never }); // the server won't store this
  const { t, code } = await round();
  await sent(t, code, 1);
  expect(await outcome(t, code)).toMatchObject({ status: "check", aiDown: true, raw: null });
  expect(reader).toHaveBeenCalledTimes(2);
  expect(await spent(t)).toEqual(total(2000));
  expect(logged()).toContain("reading failed: save");
  expect(logged()).not.toContain("SECRET");
});
