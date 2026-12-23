// Nobody is sent another player's price, reading or picture while a round is running.
// A's reading comes through the real queue, with the AI itself stood in for.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { sha256 } from "../../convex/players";
import { readScreenshot } from "../../convex/reader";
import {
  at, begin, confirm, fakeClock, finish, GO, good, hush, image, join, key, rows, screen, sent, start, started, typed, until,
  view, type T,
} from "./game";

vi.mock("../../convex/reader", async original => ({ ...await original(), readScreenshot: vi.fn<typeof readScreenshot>() }));
const reader = vi.mocked(readScreenshot);
fakeClock({ queue: true });

// Unless a test says otherwise, a picture is still being read when it ends.
const unanswered: (() => void)[] = [];
beforeEach(() => {
  hush(); // the queue's own lines
  reader.mockReset().mockImplementation(() => new Promise(done => {
    unanswered.push(() => done({ raw: screen("1"), costUsd: 0 }));
  }));
});
afterEach(() => unanswered.splice(0).forEach(answer => answer()));

const RAW = screen("₦9,800", { from: "Rawfrom Lane", labels: ["Busier than A-label"] });
const PRICE = ["980000", "9,800", "9800"];
const READING = ["Rawfrom", "A-label", "11:00"];
const IP = "203.0.113.7"; // A's, which is kept (hashed) while A's picture is being read
const fromHome = (t: T) => t.withRequestMetadata({ ip: IP }) as unknown as T;
const addresses = async (t: T) => (await rows(t)).flatMap(row => row.address ?? []);

/** A's picture, sent and read by the queue's job. */
async function checked(t: T, code: string) {
  reader.mockResolvedValueOnce({ raw: RAW, costUsd: 0.001 });
  const mine = await sent(t, code, 1);
  await until(async () => (await view(t, code, 1)).round!.mine!.status === "check");
  return mine;
}

type A = { entryId?: Id<"entries">; storageId?: Id<"_storage"> };
const STATES: Record<string, (t: T, code: string) => Promise<A>> = {
  none: async () => ({}),
  sending: async (t, code) => ({ entryId: good(await begin(t, code, 1)).entryId }),
  reading: async (t, code) => {
    const a = await sent(t, code, 1);
    await until(() => unanswered.length); // the AI has it
    return a;
  },
  check: checked,
  locked: async (t, code) => {
    const a = await checked(t, code);
    good(await confirm(t, 1, a.entryId, { answers: { place: true } }));
    return a;
  },
  retake: async (t, code) => {
    const a = await checked(t, code);
    await t.run(ctx => ctx.db.patch("entries", a.entryId, { status: "retake" }));
    return a;
  },
  out: async (t, code) => {
    const a = await checked(t, code);
    await sent(t, code, 3); // still being read at 90 seconds, so the round goes on
    // Not `at`, which would wait for the AI.
    await vi.advanceTimersByTimeAsync(GO + 90_000 - Date.now());
    return a;
  },
};

// Room codes and session tokens are random, so one could hold "9800" by chance.
const RANDOM = new Set(["code", "roomToken", "sessionToken"]);
const text = (seen: unknown) => JSON.stringify(seen, (name, value) => RANDOM.has(name) ? undefined : value);

const said = async (call: Promise<unknown>) => call.catch((error: Error) => error.message);

// Everything B can call, including with A's ids.
async function asB(t: T, code: string, a: A) {
  const b = { code, playerKey: key(2) };
  const seen = [
    await view(t, code, 2),
    await said(t.mutation(api.rooms.peek, b)),
    await said(t.mutation(api.rooms.join, { ...b, nickname: "P2", device: "phone", tzOffsetMin: 60 })),
    await said(t.mutation(api.rooms.takeHost, b)),
    await said(t.mutation(api.rooms.removePlayer, { ...b, playerId: (await view(t, code, 2)).players[0].playerId })),
    await said(start(t, code, 2)),
    await said(t.mutation(api.presence.heartbeat, { ...b, sessionId: "tab" })),
  ];
  if (a.entryId) {
    seen.push(await said(confirm(t, 2, a.entryId)));
    seen.push(await said(finish(t, 2, a.entryId, 1, await image(t))));
  }
  const own = await said(begin(t, code, 2));
  seen.push(own);
  if (typeof own === "object" && own && "entryId" in own && a.storageId) {
    seen.push(await said(finish(t, 2, own.entryId as Id<"entries">, 1, a.storageId)));
    seen.push(await said(confirm(t, 2, own.entryId as Id<"entries">)));
  }
  seen.push(await said(typed(t, code, 2, "₦1,111")));
  seen.push(await view(t, code, 2));
  return text(seen);
}

test.each(Object.keys(STATES))("B is told nothing of A's price, reading or picture while A is %s", async state => {
  const { t, code } = await started(3); // a third player keeps the round running
  await at(t, 1000);
  const a = await STATES[state](fromHome(t), code);
  await join(t, code, 4); // someone who came after the round started is told no more
  const theirs = await asB(t, code, a) + text([await view(t, code, 4), await said(begin(t, code, 4))]);
  expect((await view(t, code, 2)).round!.state).toBe("running");
  for (const secret of [...PRICE, ...READING, a.storageId, await sha256(IP)].filter(s => s !== undefined)) {
    expect(theirs).not.toContain(secret);
  }
});

test("the same things are really there to be found", async () => {
  const { t, code } = await started();
  await at(t, 1000);
  await STATES.reading(fromHome(t), code);
  expect(await addresses(t)).toEqual([await sha256(IP)]); // on the row, while it waits
  expect(text(await view(t, code, 1))).not.toContain(await sha256(IP)); // not even to A
  const a = await STATES.locked(t, code);
  const own = text(await view(t, code, 1));
  for (const secret of [...PRICE, ...READING]) expect(own).toContain(secret);
  expect(own).not.toContain(a.storageId);
});

test("after the reveal B gets A's price and labels, but never the reading or the picture", async () => {
  const { t, code } = await started();
  await at(t, 1000);
  const a = await STATES.locked(t, code);
  const b = await sent(t, code, 2);
  good(await typed(t, code, 2, "₦12,000"));
  const seen = await view(t, code, 2);
  expect(seen.round!.state).toBe("revealed");
  const json = text(seen);
  for (const shown of ["980000", "A-label", "11:00"]) expect(json).toContain(shown);
  for (const secret of ["Rawfrom", a.storageId, b.storageId]) expect(json).not.toContain(secret);
  expect(await asB(t, code, a)).not.toContain(a.storageId);
  expect(await asB(t, code, a)).not.toContain("Rawfrom");
  expect(Object.keys(seen.round!.result!.prices[0]).sort()).toEqual([
    "amountMinor", "clock", "currency", "device", "isRange", "labels", "nickname", "playerId", "taxes", "typed",
  ]);
});
