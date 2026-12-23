// One round or room that can't be handled mustn't hold up the rest.
import { expect, test, vi } from "vitest";
import { internal } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { fakeClock, START, type T } from "./game";
import { initTest } from "./setup";

const poisoned = vi.hoisted(() => ({ files: new Set<string>() }));

vi.mock("../../convex/files", async load => {
  const real = await load<typeof import("../../convex/files")>();
  return {
    ...real,
    deletePicture: async (...[ctx, id]: Parameters<typeof real.deletePicture>) => {
      if (id && poisoned.files.has(id)) throw new Error("secret words off a screen");
      return real.deletePicture(ctx, id);
    },
  };
});
vi.mock("../../convex/verdict", async load => ({
  ...await load<typeof import("../../convex/verdict")>(),
  judge: () => { throw new Error("secret words off a screen"); },
}));

fakeClock();
const HOUR = 3_600_000;

async function drain(t: T) {
  for (let i = 0; i < 20; i++) {
    vi.advanceTimersByTime(1);
    await t.finishInProgressScheduledFunctions();
  }
}

/** `count` rooms, each with one round holding one picture. The first `bad` of them can't be handled. */
async function made(count: number, bad: number, state: "running" | "revealed" = "revealed") {
  poisoned.files.clear();
  const t = initTest();
  const files: Id<"_storage">[] = [];
  await t.run(async ctx => {
    for (let n = 0; n < count; n++) {
      const roomId = await ctx.db.insert("rooms", {
        code: String(n).padStart(4, "0"), hostSince: START, isSample: false, expiresAt: START,
        target: { kind: "ride", app: "uber", appName: "Uber", pickup: "a", dropoff: "b", option: "UberX" },
      });
      const playerId = await ctx.db.insert("players",
        { roomId, nickname: "P", keyHash: "k", device: "phone", tzOffsetMin: 0 });
      const roundId = await ctx.db.insert("rounds", {
        roomId, number: 1, state, playerIds: [playerId], goAt: START, captureEndsAt: START + n,
        ...(state === "revealed" ? { revealAt: START } : {}),
      });
      const storageId = await ctx.storage.store(new Blob(["x"]));
      await ctx.db.insert("entries", { roundId, playerId, attempt: 1, status: "out", storageId });
      files.push(storageId);
    }
  });
  for (const id of files.slice(0, bad)) poisoned.files.add(id);
  const left = () => t.run(async ctx => (await ctx.db.system.query("_storage").collect()).map(f => f._id));
  const roomsLeft = () => t.run(async ctx => (await ctx.db.query("rooms").collect()).length);
  return { t, files, left, roomsLeft };
}

test.each([[3, 1], [45, 41]])("of %i due rounds, %i poisoned ones don't stop the others' pictures going", async (count, bad) => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  const { t, files, left } = await made(count, bad);
  vi.setSystemTime(START + 2 * HOUR);
  await t.mutation(internal.cleanup.pictures, {});
  await drain(t);
  expect(await left()).toEqual(files.slice(0, bad));
  expect(logged).toHaveBeenCalled();
  expect(JSON.stringify(logged.mock.calls)).not.toContain("secret");
});

test("a round that can't be settled still loses its pictures", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const { t, left } = await made(2, 0, "running");
  await t.run(async ctx => {
    for (const row of await ctx.db.query("entries").collect()) await ctx.db.patch("entries", row._id, { status: "reading" });
  });
  vi.setSystemTime(START + 2 * HOUR);
  await t.mutation(internal.cleanup.pictures, {});
  await drain(t);
  expect(await left()).toEqual([]);
});

test.each([[3, 1], [60, 51]])("of %i expired rooms, %i poisoned ones don't keep the others", async (count, bad) => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  const { t, files, left, roomsLeft } = await made(count, bad);
  vi.setSystemTime(START + HOUR);
  await t.mutation(internal.expiry.rooms, {});
  await drain(t);
  expect(await roomsLeft()).toBe(bad);
  expect(await left()).toEqual(files.slice(0, bad)); // a poisoned room is left whole
  expect(JSON.stringify(logged.mock.calls)).not.toContain("secret");
});
