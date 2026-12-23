// Plays a round in tests: rooms, phones, the clock and readings.
import { Workpool } from "@convex-dev/workpool";
import { afterEach, beforeEach, expect, onTestFinished, vi } from "vitest";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { ReadingFailed } from "../../convex/reader";
import { showReading } from "../../convex/show";
import type { Edits } from "../../shared/match";
import type { RawReading, Target } from "../../shared/types";
import { initTest } from "./setup";

export const START = new Date("2026-12-23T10:00:00Z").getTime();
export const GO = START + 5000;

/** Unless `queue`, sent pictures aren't queued for reading: a test hands in readings with `read`. */
export function fakeClock({ queue = false } = {}) {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(START);
    if (!queue) vi.spyOn(Workpool.prototype, "enqueueAction").mockResolvedValue("not queued" as never);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });
}

/** Lets the queue get on with it until `done`. Only a few seconds pass, so no round deadline does. */
export async function until(done: () => unknown) {
  for (let i = 0; i < 1000; i++) { // long enough for a mutation's own retries, which wait
    await vi.advanceTimersByTimeAsync(10);
    if (await done()) return;
  }
  throw new Error("It never happened");
}

const isQueues = (line: string) => line.startsWith('{"component":"workpool","event":"report"');

/**
 * Keeps what's logged off the screen, and hands it over to be looked at. A line that isn't the queue's own
 * and that the test hasn't told `expect` about fails it.
 */
export function hush() {
  const lines: unknown[] = [];
  const expected: string[] = [];
  for (const level of ["log", "info", "warn", "error", "debug"] as const) {
    vi.spyOn(console, level).mockImplementation((...said) => void lines.push(...said));
  }
  onTestFinished(() => {
    const said = lines.map(line => line instanceof Error ? line.message : String(line));
    expect(said.filter(line => !isQueues(line) && !expected.includes(line)), "lines nobody expected").toEqual([]);
  });
  const all = () => lines.map(line => line instanceof Error ? `${line.message} ${line.stack}` : String(line)).join("\n");
  return Object.assign(all, { expect: (line: string) => void expected.push(line) });
}

/** An AI that fails like this, and the one line that's logged of it. */
export function failure(logged: ReturnType<typeof hush>, ...[costUsd, reason, status = null]: ConstructorParameters<typeof ReadingFailed>) {
  const refused = [400, 413, 415, 422].includes(status!); // the picture's fault, so it isn't sent again
  logged.expect(refused ? `picture refused: ${status}` : `reading failed: ${reason} ${status ?? ""}`);
  return new ReadingFailed(costUsd, reason, status);
}

export type T = ReturnType<typeof initTest>;
export const ride: Target = { kind: "ride", app: "uber", appName: "Uber", pickup: "Station", dropoff: "Airport", option: "UberX" };
export const key = (n: number) => n.toString(16).padStart(64, "a");
const person = (n: number) => ({ nickname: `P${n}`, device: "phone" as const, tzOffsetMin: 60, playerKey: key(n) });

export function good<R extends object>(result: R) {
  if ("problem" in result) throw new Error(String(result.problem));
  return result as Exclude<R, { problem: string }>;
}

/** A room with players 1 (the host) to `count`. */
export async function room(count = 2, options: Parameters<typeof initTest>[0] = {}) {
  // The test backend gives each mutation a later time than the last, by 1 ms if the clock hasn't moved.
  // So the room is made a little early, and whatever a test does next happens exactly at START.
  vi.setSystemTime(START - 1000);
  const t = initTest(options);
  const { code } = good(await t.mutation(api.rooms.create, { target: ride, ...person(1) }));
  const ids: string[] = [(await t.query(api.rooms.view, { code, playerKey: key(1) }))!.meId];
  for (let n = 2; n <= count; n++) ids.push(await join(t, code, n));
  vi.setSystemTime(START);
  return { t, code, ids };
}
export const join = async (t: T, code: string, n: number) =>
  good(await t.mutation(api.rooms.join, { code, ...person(n) })).playerId;

/** A room whose first round has been started. */
export async function started(count = 2) {
  const made = await room(count);
  good(await made.t.mutation(api.rounds.start, { code: made.code, playerKey: key(1) }));
  return made;
}

/** Moves the clock to `ms` after `from`, running whatever was scheduled on the way, on time. */
export async function at(t: T, ms: number, from = GO) {
  // A scheduled run happens at whatever time the clock shows once it has moved, so it stops at
  // each of a round's fixed deadlines, and just short of where it's going.
  for (const stop of [90_000, 110_000, ms - 1, ms].filter(s => s <= ms).sort((a, b) => a - b)) {
    if (from + stop < Date.now()) continue;
    vi.advanceTimersByTime(from + stop - Date.now());
    await t.finishInProgressScheduledFunctions();
  }
}

export const view = async (t: T, code: string, n: number) =>
  (await t.query(api.rooms.view, { code, playerKey: key(n) }))!;
export const start = (t: T, code: string, n = 1) => t.mutation(api.rounds.start, { code, playerKey: key(n) });
export const begin = (t: T, code: string, n: number) => t.mutation(api.capture.begin, { code, playerKey: key(n) });
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]);
export const image = (t: T, parts: BlobPart[] = [PNG], type = "image/png") =>
  t.run(ctx => ctx.storage.store(new Blob(parts, { type })));
export const fileExists = (t: T, id: Id<"_storage">) => t.run(async ctx => (await ctx.db.system.get("_storage", id)) !== null);
/** Sends a file to the address `begin` gave, as a browser does. The app's own web addresses are under /api. */
export async function post(t: T, uploadUrl: string, parts: BlobPart[] = [PNG], headers: Record<string, string> = {}) {
  const { origin, pathname, search } = new URL(uploadUrl);
  if (`${origin}${pathname}` !== "https://test.invalid/api/upload") throw new Error(`Not our own address: ${uploadUrl}`);
  return t.fetch(`/upload${search}`, { method: "POST", body: new Blob(parts), headers });
}
export const upload = async (...sent: Parameters<typeof post>) =>
  await (await post(...sent)).json() as { ok: true } | { problem: string };
export const files = (t: T) => t.run(async ctx => (await ctx.db.system.query("_storage").collect()).map(file => file._id));
export const read = (t: T, entryId: Id<"entries">, attempt: number, raw: RawReading | null) =>
  t.run(ctx => showReading(ctx, entryId, attempt, raw));
/** Confirms what the row holds now, unless a test names an older attempt. */
export const confirm = async (t: T, n: number, entryId: Id<"entries">, edits: Edits = {}, attempt?: number) =>
  t.mutation(api.capture.confirm, {
    entryId, playerKey: key(n), edits,
    attempt: attempt ?? await t.run(async ctx => (await ctx.db.get("entries", entryId))?.attempt ?? 1),
  });
export const typed = (t: T, code: string, n: number, priceText = "₦9,800") =>
  t.mutation(api.capture.typeInstead, { code, playerKey: key(n), edits: { priceText, option: "UberX" } });

export const screen = (priceText = "₦9,800", more: Partial<RawReading> = {}): RawReading => ({
  isPriceScreen: true, appName: "Uber", offers: [{ option: "UberX", priceText }], hotelName: null,
  checkIn: null, checkOut: null, guests: null, from: "Station", to: "Airport", taxes: null, clock: "11:00",
  labels: [], ...more,
});

/** Picks a picture and gets it to the server. */
export async function sent(t: T, code: string, n: number) {
  const { entryId, attempt, uploadUrl } = good(await begin(t, code, n));
  good(await upload(t, uploadUrl));
  const storageId = await t.run(async ctx => (await ctx.db.get("entries", entryId))!.storageId!);
  return { entryId, attempt, storageId };
}
/** ...and has it read, ready to confirm. */
export async function checked(t: T, code: string, n: number, raw = screen()) {
  const mine = await sent(t, code, n);
  await read(t, mine.entryId, mine.attempt, raw);
  return mine;
}
export const rows = (t: T) => t.run(ctx => ctx.db.query("entries").collect());
export const rounds = (t: T) => t.run(ctx => ctx.db.query("rounds").collect());
