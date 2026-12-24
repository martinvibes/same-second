// A picture on its way in: one file for one attempt, only from its owner, and no picture without a row.
import { describe, expect, test, vi } from "vitest";
import { api, internal } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { rateLimiter } from "../../convex/limits";
import { sha256 } from "../../convex/players";
import {
  at, begin, bytes, confirm, fakeClock, files, GO, good, hush, key, room, rows, sent, start, started, typed, upload, view, type T,
} from "./game";

fakeClock();

const OK = { ok: true };
const NOT_YOURS = "That isn't your entry.";
const IP = "203.0.113.7";
const fromHome = (t: T, ip = IP) => t.withRequestMetadata({ ip }) as unknown as T;
const demos = (t: T) => t.run(ctx => ctx.db.query("demos").collect());
/** The pictures the app holds, and the ones its rows name. */
const held = async (t: T) => ({
  stored: (await files(t)).sort(),
  named: [...await rows(t), ...await demos(t)].flatMap(row => row.storageId ?? []).sort(),
});
async function playing(count = 2) {
  const made = await started(count);
  await at(made.t, 1000);
  return made;
}

describe.each(["round", "demo"] as const)("for a %s", kind => {
  /** Something waiting for a picture, and how its owner, or person `n`, sends it one. */
  const opened = async () => {
    const { t, code } = await playing();
    if (kind === "round") {
      const begun = good(await begin(t, code, 1));
      return { t, send: (parts?: BlobPart[], n = 1) => upload(t, n, begun, parts) };
    }
    const { demoId } = good(await t.mutation(api.demo.begin, { playerKey: key(1) }));
    return { t, send: async (parts?: BlobPart[], n = 1) =>
      t.mutation(api.demo.send, { demoId, playerKey: key(n), bytes: await bytes(parts) }) };
  };

  test.each([
    ["PNG", [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], "image/png"],
    ["JPEG", [0xff, 0xd8, 0xff, 0xe0], "image/jpeg"],
    ["WebP", [...Buffer.from("RIFF\0\0\0\0WEBP")], "image/webp"],
  ])("a %s is stored as what it is", async (_, start, type) => {
    const { t, send } = await opened();
    expect(await send([new Uint8Array(start)])).toEqual(OK);
    const { stored, named } = await held(t);
    expect(stored).toHaveLength(1);
    expect(named).toEqual(stored);
    expect(await t.run(ctx => ctx.db.system.get("_storage", stored[0]!))).toMatchObject({ contentType: type, size: start.length });
  });

  test("only one file is stored, even of two sent at once", async () => {
    const { t, send } = await opened();
    expect(await Promise.all([send(), send()])).toContainEqual(OK);
    await send();
    expect((await held(t)).stored).toHaveLength(1);
  });

  test("a refused file isn't stored, and nor is another after it", async () => {
    const { t, send } = await opened();
    expect(await send(["hello"])).toEqual({ problem: "Send a screenshot as a picture." });
    await send();
    expect(await files(t)).toEqual([]);
  });

  test("nobody else can send it", async () => {
    const { t, send } = await opened();
    const answer = await send(undefined, 2).catch((error: Error) => ({ problem: error.message }));
    expect(answer).toHaveProperty("problem");
    expect(await files(t)).toEqual([]);
    expect(await send()).toEqual(OK); // and nothing has changed for its owner
  });
});

describe("no picture is ever without an owner", () => {
  test("an older attempt that arrives late is quietly not stored, and a newer one deletes the older picture at once", async () => {
    const { t, code } = await playing();
    const first = good(await begin(t, code, 1));
    const second = good(await begin(t, code, 1));
    for (const parts of [undefined, ["not a picture"], [new Uint8Array(2 * 1024 * 1024 + 1)]]) {
      expect(await upload(t, 1, first, parts)).toEqual(OK); // no news to someone who has moved on
    }
    expect(await files(t)).toEqual([]);
    expect((await view(t, code, 1)).round!.mine).toMatchObject({ attempt: second.attempt, status: "sending" });
    good(await upload(t, 1, second));
    expect((await held(t)).stored).toHaveLength(1);
    good(await begin(t, code, 1));
    expect(await files(t)).toEqual([]);
  });

  test("an attempt nobody was given stores nothing", async () => {
    const { t, code } = await playing();
    const { entryId } = good(await begin(t, code, 1));
    await upload(t, 1, { entryId, attempt: 2 });
    expect(await files(t)).toEqual([]);
  });

  test("if the picture can't be put on its row, it isn't stored either", async () => {
    hush();
    const { t, code } = await playing();
    const begun = good(await begin(t, code, 1));
    const { Workpool } = await import("@convex-dev/workpool");
    vi.mocked(Workpool.prototype.enqueueAction).mockRejectedValueOnce(new Error("no room in the queue"));
    await expect(upload(t, 1, begun)).rejects.toThrow("no room in the queue");
    expect(await files(t)).toEqual([]);
    good(await upload(t, 1, begun)); // the same one can be sent again
  });

  test("someone removed from the room can't send what they had begun", async () => {
    const { t, code, ids } = await playing();
    const begun = good(await begin(t, code, 2));
    await t.run(ctx => ctx.db.patch("players", ids[1] as Id<"players">, { removed: true }));
    await expect(upload(t, 2, begun)).rejects.toThrow(NOT_YOURS);
    expect(await files(t)).toEqual([]);
  });

  test("a whole round, with every way to lose a picture, leaves only the ones on its rows, and the wipe takes those", async () => {
    const { t, code } = await playing(3);
    await sent(t, code, 1);
    await sent(t, code, 1);
    const typedOver = good(await begin(t, code, 2));
    good(await typed(t, code, 2));
    good(await upload(t, 2, typedOver)); // quietly not kept
    const late = good(await begin(t, code, 3));
    vi.setSystemTime(GO + 111_000);
    expect(await upload(t, 3, late)).toEqual({ problem: "That arrived too late for this round." });
    const { stored, named } = await held(t);
    expect(stored).toHaveLength(1);
    expect(named).toEqual(stored);
    const [{ _id: roundId }] = await t.run(ctx => ctx.db.query("rounds").collect());
    await t.mutation(internal.cleanup.wipeOverdue, { roundId });
    expect(await held(t)).toEqual({ stored: [], named: [] });
  });
});

test("before anyone plays no picture can be begun", async () => {
  const { t, code } = await room(2);
  expect(await begin(t, code, 1)).toHaveProperty("problem");
  good(await start(t, code));
  expect(await begin(t, code, 1)).toHaveProperty("problem");
  expect(await rows(t)).toEqual([]);
});

describe("pictures from one network", () => {
  const TOO_MANY = { problem: "Too many pictures came from your network. Type the price instead." };
  /** Counting is done in the background, within a second. */
  const settled = async (t: T) => {
    for (let i = 0; i < 10; i++) {
      vi.advanceTimersByTime(100);
      await t.finishInProgressScheduledFunctions();
    }
  };
  /** Whether this many more would be taken now. */
  const left = async (t: T, count: number) => {
    await settled(t);
    return t.run(async ctx => (await rateLimiter.check(ctx, "pictureAddress", { key: await sha256(IP), count })).ok);
  };

  test("the address is taken as the picture arrives", async () => {
    const { t, code } = await playing();
    good(await upload(fromHome(t), 1, good(await begin(t, code, 1))));
    expect((await rows(t))[0]!.address).toBe(await sha256(IP));
  });

  test("12 people at home play three rounds, changing their picture once in each, and nobody is refused", async () => {
    const { t, code } = await room(12);
    const home = fromHome(t);
    for (let played = 0; played < 3; played++) {
      const { goAt } = good(await start(home, code));
      await at(t, 1000, goAt);
      for (const _ of ["first", "again"]) for (let n = 1; n <= 12; n++) await sent(home, code, n);
      expect(await files(t)).toHaveLength(12 * (played + 1));
      for (let n = 1; n <= 12; n++) good(await typed(home, code, n));
      await at(t, 10_000, goAt);
    }
    expect([await left(t, 48), await left(t, 50)]).toEqual([true, false]); // all 72 were counted
  });

  test.each([
    ["during the 90 seconds", 10_000],
    ["after them, for a picture that was on its way", 100_000],
  ])("the 121st in an hour isn't stored, and its sender can type at once: %s", async (_, arrives) => {
    const { t, code } = await playing(3);
    const [one, two] = [good(await begin(t, code, 1)), good(await begin(t, code, 2))];
    vi.setSystemTime(GO + arrives);
    await t.run(async ctx => rateLimiter.limit(ctx, "pictureAddress", { key: await sha256(IP), count: 120 }));
    await settled(t);
    expect(await upload(fromHome(t), 1, one)).toEqual(TOO_MANY);
    expect(await files(t)).toEqual([]);
    expect((await view(t, code, 1)).round!.mine).toMatchObject({ status: "check", aiDown: true, raw: null });
    good(await confirm(t, 1, one.entryId, { priceText: "₦9,800", option: "UberX" }));
    expect((await view(t, code, 1)).round!.mine).toMatchObject({ status: "locked", entry: { amountMinor: 980_000, typed: true } });

    good(await upload(fromHome(t, "198.51.100.9"), 2, two)); // another network isn't held up
  });

  test("only what is stored for a round counts", async () => {
    const { t, code } = await playing();
    const home = fromHome(t);
    const first = good(await begin(t, code, 1));
    const second = good(await begin(t, code, 1));
    good(await upload(home, 1, first));
    expect(await upload(home, 1, second, ["hello"])).toHaveProperty("problem");
    const { demoId } = good(await t.mutation(api.demo.begin, { playerKey: key(1) }));
    good(await home.mutation(api.demo.send, { demoId, playerKey: key(1), bytes: await bytes() }));
    expect(await left(t, 120)).toBe(true);
    await sent(home, code, 1);
    expect(await left(t, 120)).toBe(false);
  });
});
