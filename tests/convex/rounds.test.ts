import { expect, test, vi } from "vitest";
import { api, internal } from "../../convex/_generated/api";
import {
  at, begin, checked, confirm, fakeClock, fileExists, finish, GO, good, image, join, key, read, room, rounds, rows,
  screen, sent, start, started, typed, view, type T,
} from "./game";

fakeClock();

const takeHost = (t: T, code: string, n: number) => t.mutation(api.rooms.takeHost, { code, playerKey: key(n) });
const remove = (t: T, code: string, n: number, playerId: string) =>
  t.mutation(api.rooms.removePlayer, { code, playerKey: key(n), playerId: playerId as never });
const round = async (t: T, code: string, n = 1) => (await view(t, code, n)).round!;
const statuses = async (t: T, code: string, n = 1) => (await round(t, code, n)).statuses.map(s => s.status);

const WAIT = { problem: "Wait for GO." };
const UP = { problem: "The 90 seconds are up." };
const LOCKED = { problem: "Your price is already locked in." };
const MOVED_ON = { problem: "This round has moved on without your price." };
const LATE_JOINER = { problem: "This round started before you joined. You're in the next one." };
const TOO_LATE = { problem: "That arrived too late for this round." };
const WAIT_ROUND = { problem: "Wait until this round ends." };

test("before any round there is nothing to show", async () => {
  const { t, code } = await room();
  expect(await view(t, code, 1)).toMatchObject({ round: null, history: [], pattern: null });
  expect(await begin(t, code, 1)).toEqual(WAIT);
  expect(await typed(t, code, 1)).toEqual(WAIT);
});

test("starting needs the host and a second device", async () => {
  const alone = await room(1);
  expect(await start(alone.t, alone.code)).toEqual({ problem: "You need one more device to start." });
  const { t, code } = await room();
  expect(await start(t, code, 2)).toEqual({ problem: "Only the host can start." });
  await expect(start(t, code, 3)).rejects.toThrow("not in this room");
  expect(await rounds(t)).toEqual([]);
});

test("GO is 5 seconds ahead, capture lasts 90, and a second start changes nothing", async () => {
  const { t, code, ids } = await room();
  expect(await start(t, code)).toEqual({ goAt: GO });
  expect(await round(t, code)).toMatchObject({
    number: 1, state: "running", goAt: GO, captureEndsAt: GO + 90_000, revealAt: null, playing: true,
    statuses: ids.map(playerId => ({ playerId, status: "waiting" })), mine: null, result: null,
  });
  await at(t, 30_000);
  expect(await start(t, code)).toEqual({ goAt: GO });
  expect(await rounds(t)).toHaveLength(1);
});

test("the next round can't start until the cards have flipped", async () => {
  const { t, code } = await started();
  await at(t, 0);
  good(await typed(t, code, 1));
  good(await typed(t, code, 2));
  await at(t, 1499);
  expect(await start(t, code)).toEqual({ goAt: GO });
  await at(t, 1500);
  expect(await start(t, code)).toEqual({ goAt: Date.now() + 5000 });
  expect(await round(t, code)).toMatchObject({ number: 2, state: "running", mine: null, result: null });
});

test("a room stops at 50 rounds", async () => {
  const { t, code } = await started();
  await at(t, 200_000);
  await t.run(async ctx => ctx.db.patch("rounds", (await ctx.db.query("rounds").first())!._id, { number: 50 }));
  expect(await start(t, code)).toEqual({ problem: "This room has played 50 rounds. Start a new one." });
});

test("nothing can be sent before GO", async () => {
  const { t, code } = await started();
  await at(t, -2); // two calls, a millisecond apart
  expect(await begin(t, code, 1)).toEqual(WAIT);
  expect(await typed(t, code, 1)).toEqual(WAIT);
  expect(await rows(t)).toEqual([]);
  await at(t, 0);
  expect(await begin(t, code, 1)).toMatchObject({ attempt: 1, uploadUrl: expect.any(String) });
  expect((await rows(t))[0]).toMatchObject({ status: "sending", pickedAt: GO });
});

test("a picture picked at 89 seconds may arrive at 105", async () => {
  const { t, code } = await started();
  await at(t, 89_000);
  const { entryId, attempt } = good(await begin(t, code, 1));
  await at(t, 105_000);
  expect(await finish(t, 1, entryId, attempt, await image(t))).toEqual({ ok: true });
  expect((await round(t, code)).mine).toMatchObject({ status: "reading", why: null });
});

test.each([110_000, 111_000])("a picture arriving %i ms after GO is late, and deleted", async ms => {
  const { t, code } = await started();
  await at(t, 89_999);
  const { entryId, attempt } = good(await begin(t, code, 1));
  vi.setSystemTime(GO + ms); // the scheduled job hasn't run
  const storageId = await image(t);
  expect(await finish(t, 1, entryId, attempt, storageId)).toEqual(TOO_LATE);
  expect(await fileExists(t, storageId)).toBe(false);
  expect((await round(t, code)).mine).toMatchObject({ status: "out", why: "late" });
});

test("the server holds the 90 seconds even before the scheduled job runs", async () => {
  const { t, code } = await started();
  vi.setSystemTime(GO + 90_000);
  expect(await begin(t, code, 1)).toEqual(UP);
  expect(await typed(t, code, 2)).toEqual(UP);
});

test("everyone locked reveals at once, with the cards flipping 1.5 seconds later", async () => {
  const { t, code, ids } = await started();
  await at(t, 1000);
  const a = await checked(t, code, 1, screen("₦9,800"));
  const b = await checked(t, code, 2, screen("₦12,000"));
  await at(t, 20_000);
  expect(await confirm(t, 1, a.entryId)).toEqual({ ok: true });
  expect(await round(t, code, 2)).toMatchObject({ state: "running", result: null });
  await at(t, 25_000);
  expect(await confirm(t, 2, b.entryId)).toEqual({ ok: true });
  const seen = await round(t, code);
  expect(seen).toMatchObject({ state: "revealed", revealAt: GO + 26_500 });
  expect(seen.result!.verdict).toMatchObject({
    kind: "different", compared: ids, lowIds: [ids[0]], highIds: [ids[1]], gapMinor: 220_000, currency: "NGN",
  });
  expect(seen.result!.prices).toEqual([
    { playerId: ids[0], nickname: "P1", device: "phone", amountMinor: 980_000, isRange: false, currency: "NGN",
      taxes: "not_shown", clock: "11:00", typed: false, labels: [] },
    expect.objectContaining({ playerId: ids[1], amountMinor: 1_200_000 }),
  ]);
});

test("a price not confirmed in time is left out and the others are judged", async () => {
  const { t, code, ids } = await started(3);
  await at(t, 1000);
  good(await typed(t, code, 1, "₦9,800"));
  good(await typed(t, code, 2, "₦9,900"));
  await at(t, 79_999);
  const c = await sent(t, code, 3);
  await at(t, 80_000);
  await read(t, c.entryId, c.attempt, screen());
  expect((await round(t, code, 3)).mine).toMatchObject({ status: "check", confirmBy: GO + 125_000 });
  await at(t, 124_999);
  expect((await round(t, code)).state).toBe("running");
  await at(t, 125_000);
  const seen = await round(t, code);
  expect(seen).toMatchObject({ state: "revealed", revealAt: GO + 126_500 });
  expect(seen.result!.verdict).toMatchObject({
    kind: "different", compared: ids.slice(0, 2), absent: [{ playerId: ids[2], nickname: "P3", why: "unconfirmed" }],
  });
  expect(seen.result!.prices).toHaveLength(2);
  expect(await confirm(t, 3, c.entryId)).toEqual(MOVED_ON);
});

test.each([
  [10_000, 90_000], // 45 seconds would cut them off while others haven't even sent
  [80_000, 125_000],
  [109_000, 154_000],
  [130_000, 170_000], // never past the hard stop
])("a reading at %i ms must be confirmed by %i ms after GO", async (readAt, confirmBy) => {
  const { t, code } = await started();
  await at(t, 1000);
  const a = await sent(t, code, 1);
  await at(t, readAt);
  await read(t, a.entryId, a.attempt, screen());
  expect((await round(t, code)).mine).toMatchObject({ status: "check", confirmBy: GO + confirmBy });
  vi.setSystemTime(GO + confirmBy);
  expect(await confirm(t, 1, a.entryId)).toEqual(MOVED_ON);
  expect((await round(t, code)).mine).toMatchObject({ status: "out", why: "unconfirmed" });
});

test("confirming just before the deadline works, and confirming twice changes nothing", async () => {
  const { t, code } = await started();
  await at(t, 1000);
  const a = await checked(t, code, 1);
  vi.setSystemTime(GO + 89_999);
  expect(await confirm(t, 1, a.entryId)).toEqual({ ok: true });
  expect(await confirm(t, 1, a.entryId, { priceText: "₦1" })).toEqual({ ok: true });
  expect((await round(t, code)).mine).toMatchObject({ status: "locked", entry: { amountMinor: 980_000 } });
});

test("confirm passes on what is wrong, and needs a reading", async () => {
  const { t, code } = await started();
  await at(t, 1000);
  const a = await sent(t, code, 1);
  expect(await confirm(t, 1, a.entryId)).toEqual({ problem: "That price isn't ready to confirm yet." });
  await read(t, a.entryId, a.attempt, screen("₦9,800", { from: null }));
  expect(await confirm(t, 1, a.entryId)).toEqual({ problem: "Please answer every question first." });
  expect(await confirm(t, 1, a.entryId, { priceText: "x".repeat(81) })).toEqual({ problem: "That's too long." });
  expect((await round(t, code)).mine).toMatchObject({ status: "check" });
});

test("confirming an older attempt changes nothing, so a second tab can't lock a newer reading", async () => {
  const { t, code } = await started();
  await at(t, 1000);
  const old = await checked(t, code, 1, screen("₦1,000"));
  const next = await checked(t, code, 1, screen("₦2,000"));
  expect(await confirm(t, 1, next.entryId, { priceText: "₦1" }, old.attempt))
    .toEqual({ problem: "That price has changed. Check it again." });
  expect((await round(t, code)).mine).toMatchObject({ status: "check", entry: null });
  good(await confirm(t, 1, next.entryId, {}, next.attempt));
  expect(await confirm(t, 1, next.entryId, {}, old.attempt)).toEqual({ ok: true }); // already locked
  expect((await round(t, code)).mine).toMatchObject({ entry: { amountMinor: 200_000 } });
});

test("a price confirmed before its replacement has arrived is locked in, and the replacement is thrown away", async () => {
  const { t, code } = await started();
  await at(t, 1000);
  const old = await checked(t, code, 1, screen("₦1,000"));
  const next = good(await begin(t, code, 1));
  expect(await confirm(t, 1, old.entryId, {}, old.attempt)).toEqual({ ok: true });
  expect((await round(t, code)).mine).toMatchObject({ status: "locked", entry: { amountMinor: 100_000, typed: false } });

  const late = await image(t);
  expect(await finish(t, 1, next.entryId, next.attempt, late)).toEqual({ ok: true });
  expect(await fileExists(t, late)).toBe(false);
  expect((await round(t, code)).mine).toMatchObject({ status: "locked", entry: { amountMinor: 100_000 } });
});

test("once the replacement has arrived, the earlier price can't be confirmed, nor under the new attempt", async () => {
  const { t, code } = await started();
  await at(t, 1000);
  const old = await checked(t, code, 1, screen("₦1,000"));
  const next = good(await begin(t, code, 1));
  const NOT_YET = { problem: "That price isn't ready to confirm yet." };
  expect(await confirm(t, 1, next.entryId, {}, next.attempt)).toEqual(NOT_YET);
  good(await finish(t, 1, next.entryId, next.attempt, await image(t)));
  expect(await confirm(t, 1, old.entryId, {}, old.attempt)).toEqual({ problem: "That price has changed. Check it again." });
  expect(await confirm(t, 1, next.entryId, {}, next.attempt)).toEqual(NOT_YET);
  expect((await round(t, code)).mine).toMatchObject({ status: "reading", raw: null, entry: null });
});

test("text read off a screenshot is cleaned before others can see it", async () => {
  const { t, code } = await started();
  await at(t, 1000);
  const odd = (text: string) => `${text}\u202E\u0007`;
  const a = await checked(t, code, 1, screen("₦9,800", {
    appName: odd("Bolt"), offers: [{ option: odd("Black"), priceText: "₦9,800" }], labels: [odd("Busy")],
  }));
  expect((await round(t, code)).mine!.raw)
    .toMatchObject({ appName: "Bolt", offers: [{ option: "Black" }], labels: ["Busy"] });
  good(await confirm(t, 1, a.entryId, { offerIndex: 0 }));
  good(await typed(t, code, 2));
  const { result } = await round(t, code, 2);
  for (const odd of ["\u202E", "\\u0007"]) expect(JSON.stringify(result)).not.toContain(odd);
  expect(result!.prices[0].labels).toEqual(["Busy"]);
});

test("when the reading fails the owner types the price at the check step", async () => {
  const { t, code } = await started();
  await at(t, 1000);
  const a = await sent(t, code, 1);
  await read(t, a.entryId, a.attempt, null);
  expect((await round(t, code)).mine).toMatchObject({ status: "check", raw: null });
  expect(await confirm(t, 1, a.entryId, { priceText: "₦9,800", option: "UberX" })).toEqual({ ok: true });
  expect((await round(t, code)).mine).toMatchObject({ status: "locked", entry: { typed: true } });
});

test("typed text that others will see is cleaned", async () => {
  const { t, code } = await started();
  await at(t, 1000);
  good(await t.mutation(api.capture.typeInstead, {
    code, playerKey: key(1), edits: { priceText: "₦9,800", option: "Black\u202E\u0007" },
  }));
  good(await typed(t, code, 2));
  expect((await round(t, code)).result!.verdict.excluded)
    .toEqual([expect.objectContaining({ detail: "Black, but the round is for UberX" })]);
});

test("nobody sends anything: not_enough as soon as capture closes", async () => {
  const { t, code, ids } = await started();
  await at(t, 89_999);
  expect((await round(t, code)).state).toBe("running");
  await at(t, 90_000);
  const seen = await round(t, code);
  expect(seen).toMatchObject({ state: "revealed", revealAt: GO + 91_500 });
  expect(seen.result).toEqual({
    verdict: expect.objectContaining({
      kind: "not_enough", absent: ids.map((playerId, i) => ({ playerId, nickname: `P${i + 1}`, why: "missing" })),
    }),
    prices: [],
  });
  expect(await statuses(t, code)).toEqual(["out", "out"]);
});

test("whatever is still unsettled is put out at the hard stop, 80 seconds after capture closes", async () => {
  const { t, code } = await started();
  await at(t, 1000);
  await sent(t, code, 1); // never read
  good(await typed(t, code, 2));
  await at(t, 169_999);
  expect(await statuses(t, code)).toEqual(["sent", "locked"]);
  await at(t, 170_000);
  expect(await round(t, code)).toMatchObject({ state: "revealed", revealAt: GO + 171_500 });
  expect((await round(t, code)).result!.verdict.absent).toMatchObject([{ why: "unreadable" }]);
});

test("others see only how far along someone is", async () => {
  const { t, code } = await started();
  await at(t, 1000);
  const step = async () => (await statuses(t, code, 2))[0];
  expect(await step()).toBe("waiting");
  const { entryId, attempt } = good(await begin(t, code, 1));
  expect(await step()).toBe("sending");
  good(await finish(t, 1, entryId, attempt, await image(t)));
  expect(await step()).toBe("sent");
  await read(t, entryId, attempt, screen());
  expect(await step()).toBe("sent");
  good(await confirm(t, 1, entryId));
  expect(await step()).toBe("locked");
  await t.run(ctx => ctx.db.patch("entries", entryId, { status: "retake" }));
  expect(await step()).toBe("waiting");
});

test("a picture that never gets confirmed as a price can be retaken until capture closes", async () => {
  const { t, code } = await started();
  await at(t, 1000);
  const a = await checked(t, code, 1);
  await t.run(ctx => ctx.db.patch("entries", a.entryId, { status: "retake" }));
  const again = good(await begin(t, code, 1));
  expect(again).toMatchObject({ entryId: a.entryId, attempt: 2 });
  await t.run(ctx => ctx.db.patch("entries", a.entryId, { status: "retake" }));
  await at(t, 90_000);
  expect((await round(t, code)).mine).toMatchObject({ status: "out", why: "unreadable" });
});

test("retaking: the old picture goes, and its late upload and reading change nothing", async () => {
  const { t, code } = await started();
  await at(t, 1000);
  const first = good(await begin(t, code, 1));
  const old = await checked(t, code, 1, screen("₦1,000"));
  expect(old.attempt).toBe(2);
  const next = good(await begin(t, code, 1));
  expect(next.attempt).toBe(3);
  expect(await fileExists(t, old.storageId)).toBe(false);
  expect((await round(t, code)).mine).toMatchObject({ status: "sending", entry: null, confirmBy: null });

  const slow = await image(t);
  expect(await finish(t, 1, first.entryId, first.attempt, slow)).toEqual({ ok: true });
  expect(await fileExists(t, slow)).toBe(false);
  await read(t, old.entryId, old.attempt, screen("₦1,000"));
  expect((await round(t, code)).mine).toMatchObject({ status: "sending", attempt: 3 });

  const picture = await image(t);
  good(await finish(t, 1, next.entryId, next.attempt, picture));
  await read(t, old.entryId, old.attempt, screen("₦1,000"));
  expect((await round(t, code)).mine).toMatchObject({ status: "reading", raw: null });
  await read(t, next.entryId, next.attempt, screen("₦2,000"));
  await read(t, next.entryId, next.attempt, screen("₦3,000")); // a repeat
  good(await confirm(t, 1, next.entryId));
  expect((await round(t, code)).mine).toMatchObject({ entry: { amountMinor: 200_000 } });
  expect(await fileExists(t, picture)).toBe(true);
});

test("a picture must exist and can't be used twice", async () => {
  const { t, code } = await started();
  await at(t, 1000);
  const a = await sent(t, code, 1);
  const b = good(await begin(t, code, 2));
  const gone = await image(t);
  await t.run(ctx => ctx.storage.delete(gone));
  expect(await finish(t, 2, b.entryId, b.attempt, gone)).toEqual({ problem: "That picture didn't arrive. Try again." });
  for (const attempt of [b.attempt, b.attempt - 1]) {
    expect(await finish(t, 2, b.entryId, attempt, a.storageId)).toEqual({ problem: "That picture was already sent." });
  }
  expect(await fileExists(t, a.storageId)).toBe(true);
  await expect(finish(t, 2, b.entryId, 9, await image(t))).rejects.toThrow("attempt");
});

test("typing replaces whatever was under way, and a reading that arrives afterwards changes nothing", async () => {
  const { t, code } = await started();
  await at(t, 1000);
  const a = await sent(t, code, 1);
  expect(await typed(t, code, 1, "₦5,000")).toEqual({ ok: true });
  await read(t, a.entryId, a.attempt, screen("₦1,000"));
  expect((await round(t, code)).mine).toMatchObject({ status: "locked", raw: null, entry: { amountMinor: 500_000 } });
  expect(await typed(t, code, 1, "₦6,000")).toEqual(LOCKED);
  expect(await begin(t, code, 1)).toEqual(LOCKED);
});

test("a late upload after typing is thrown away quietly", async () => {
  const { t, code } = await started();
  await at(t, 1000);
  const { entryId, attempt } = good(await begin(t, code, 1));
  good(await typed(t, code, 1));
  const picture = await image(t);
  expect(await finish(t, 1, entryId, attempt, picture)).toEqual({ ok: true });
  expect(await fileExists(t, picture)).toBe(false);
  expect((await round(t, code)).mine).toMatchObject({ status: "locked" });
});

test.each(["sending", "reading", "check"])("after 90 seconds someone still %s can type", async stage => {
  const { t, code } = await started();
  await at(t, 60_000);
  if (stage === "sending") good(await begin(t, code, 1));
  if (stage === "reading") await sent(t, code, 1);
  if (stage === "check") await checked(t, code, 1); // to confirm by 105 seconds
  good(await typed(t, code, 2));
  await at(t, 95_000);
  expect((await round(t, code)).state).toBe("running");
  expect(await typed(t, code, 1, "₦5,000")).toEqual({ ok: true });
  expect((await round(t, code)).state).toBe("revealed");
});

test("a typed price is refused after 90 seconds for someone who hadn't started", async () => {
  const { t, code } = await started();
  await at(t, 1000);
  await sent(t, code, 2);
  await at(t, 95_000);
  expect(await typed(t, code, 1)).toEqual(UP);
  expect(await begin(t, code, 1)).toEqual(UP);
});

test("B can't send or confirm A's entry, and learns nothing by trying", async () => {
  const { t, code } = await started();
  await at(t, 1000);
  const a = await checked(t, code, 1);
  await expect(confirm(t, 2, a.entryId)).rejects.toThrow("That isn't your entry.");
  await expect(finish(t, 2, a.entryId, a.attempt, await image(t))).rejects.toThrow("That isn't your entry.");
  expect((await round(t, code)).mine).toMatchObject({ status: "check" });
  const gone = await t.run(async ctx => {
    const row = (await ctx.db.query("entries").first())!;
    await ctx.db.delete("entries", row._id);
    return row._id;
  });
  await expect(confirm(t, 2, gone)).rejects.toThrow("That isn't your entry.");
});

test("the host leaving changes nothing, and nobody is replaced or removed mid-round", async () => {
  const { t, code, ids } = await started(3);
  await at(t, 60_000);
  expect(await takeHost(t, code, 2)).toEqual(WAIT_ROUND);
  expect(await remove(t, code, 1, ids[2])).toEqual(WAIT_ROUND);
  good(await typed(t, code, 2));
  good(await typed(t, code, 3, "₦10,000"));
  await at(t, 90_000);
  expect((await round(t, code, 2)).result!.verdict).toMatchObject({ kind: "different", absent: [{ playerId: ids[0] }] });
  expect(await takeHost(t, code, 2)).toEqual({ ok: true });
  expect(await remove(t, code, 2, ids[2])).toEqual({ ok: true });
});

test("someone removed after a round is still in its result", async () => {
  const { t, code, ids } = await started(3);
  await at(t, 1000);
  for (const n of [1, 2, 3]) good(await typed(t, code, n, `₦${n},000`));
  good(await remove(t, code, 1, ids[2]));
  const seen = await round(t, code);
  expect(seen.result!.prices.map(p => p.nickname)).toEqual(["P1", "P2", "P3"]);
  expect(seen.statuses).toHaveLength(3);
});

test("a late joiner watches, isn't listed as missing, and plays the next round", async () => {
  const { t, code, ids } = await started();
  await at(t, 1000);
  const late = await join(t, code, 3);
  expect(await begin(t, code, 3)).toEqual(LATE_JOINER);
  expect(await typed(t, code, 3)).toEqual(LATE_JOINER);
  expect(await round(t, code, 3)).toMatchObject({ playing: false, mine: null });
  expect((await round(t, code, 3)).statuses.map(s => s.playerId)).toEqual(ids);
  await at(t, 90_000);
  const result = (await round(t, code, 3)).result!;
  expect(result.verdict.absent.map(a => a.playerId)).toEqual(ids);
  expect(JSON.stringify(result)).not.toContain(late);
  expect(await begin(t, code, 3)).toEqual(LATE_JOINER);
  await at(t, 91_500);
  good(await start(t, code));
  expect(await round(t, code, 3)).toMatchObject({ number: 2, playing: true });
});

test("settling twice changes nothing, nor does a job that arrives after the next round has started", async () => {
  const { t, code } = await started();
  await at(t, 1000);
  good(await typed(t, code, 1));
  good(await typed(t, code, 2));
  const first = (await rounds(t))[0];
  const again = () => t.mutation(internal.settle.run, { roundId: first._id, at: GO + 500_000 });
  await at(t, 3000);
  await again();
  expect(await rounds(t)).toEqual([first]);
  good(await start(t, code));
  await again();
  expect((await rounds(t))[1]).toMatchObject({ state: "running" });
  await at(t, 171_000); // the first round's jobs have all come and gone
  expect((await rounds(t))[0]).toEqual(first);
});

test("a job run by a clock that is a little behind still settles", async () => {
  const { t } = await started();
  const { _id } = (await rounds(t))[0];
  vi.setSystemTime(GO + 89_997);
  await t.mutation(internal.settle.run, { roundId: _id, at: GO + 90_000 });
  expect((await rounds(t))[0]).toMatchObject({ state: "revealed" });
});

test.each([
  ["start", (t: T, code: string) => start(t, code)],
  ["takeHost", (t: T, code: string) => takeHost(t, code, 2)],
  ["removePlayer", (t: T, code: string, ids: string[]) => remove(t, code, 1, ids[1])],
])("a round whose jobs never ran doesn't block %s", async (_, call) => {
  const { t, code, ids } = await started();
  await at(t, 1000);
  await sent(t, code, 1);
  vi.setSystemTime(GO + 500_000);
  expect(await call(t, code, ids)).not.toHaveProperty("problem");
  expect((await rounds(t))[0]).toMatchObject({ state: "revealed" });
});

test("someone put out by a job from a slightly fast clock can't come back", async () => {
  const { t, code } = await started(3);
  await at(t, 1000);
  await sent(t, code, 3); // keeps the round running
  const { _id } = (await rounds(t))[0];
  vi.setSystemTime(GO + 89_000);
  await t.mutation(internal.settle.run, { roundId: _id, at: GO + 90_000 });
  expect(await begin(t, code, 1)).toEqual(MOVED_ON);
  expect(await typed(t, code, 2)).toEqual(MOVED_ON);
  expect((await round(t, code)).mine).toMatchObject({ status: "out", attempt: 0 });
});

test("a wild reading is cut down, so it can't make the round too big to store", async () => {
  const { t, code } = await started();
  await at(t, 1000);
  const long = "🚕".repeat(5000);
  await checked(t, code, 1, screen("₦9,800", { labels: Array(50).fill(long), clock: long, from: long }));
  const raw = (await round(t, code)).mine!.raw!;
  expect(raw.labels).toEqual(Array(10).fill("🚕".repeat(200))); // whole characters only
  expect([raw.clock, raw.from]).toEqual(["🚕".repeat(200), "🚕".repeat(200)]);
});

test("history lists earlier rounds, and after 5 the pattern names who paid most", async () => {
  const { t, code } = await room();
  const goAts: number[] = [];
  for (let n = 1; n <= 5; n++) {
    const { goAt } = good(await start(t, code));
    goAts.push(goAt);
    await at(t, 0, goAt);
    good(await typed(t, code, 1, n === 5 ? "₦9,000" : "₦10,000"));
    good(await typed(t, code, 2, "₦9,000"));
    await at(t, 2000, goAt);
  }
  const seen = await view(t, code, 2);
  expect(seen.history).toEqual([1, 2, 3, 4].map(number =>
    ({ number, goAt: goAts[number - 1], kind: "different", gapPct: 11.1 })));
  expect(seen.pattern).toBe("P1 had the highest price in 4 of 5 rounds");
  good(await start(t, code));
  expect((await view(t, code, 1)).history.map(h => h.number)).toEqual([1, 2, 3, 4, 5]);
});

// Every combination of what 2 or 3 people might do, run to the hard stop.
const DOES = {
  nothing: { ends: "out", why: "missing" },
  begins: { ends: "out", why: "late" },
  sends: { ends: "out", why: "unreadable" },
  reads: { ends: "out", why: "unconfirmed" },
  locks: { ends: "locked", why: undefined },
  types: { ends: "locked", why: undefined },
};
type Does = keyof typeof DOES;
const does = Object.keys(DOES) as Does[];
const combos = (count: number): Does[][] =>
  count === 0 ? [[]] : combos(count - 1).flatMap(rest => does.map(d => [...rest, d]));

async function play(t: T, code: string, n: number, what: Does) {
  if (what === "begins") good(await begin(t, code, n));
  if (what === "sends") await sent(t, code, n);
  if (what === "reads") await checked(t, code, n);
  if (what === "locks") good(await confirm(t, n, (await checked(t, code, n)).entryId));
  if (what === "types") good(await typed(t, code, n));
}

test.each([2, 3])("with %i players, every combination is revealed once and nobody is left unsettled", async count => {
  for (const combo of combos(count)) {
    const { t, code, ids } = await started(count);
    await at(t, 1000);
    for (const [i, what] of combo.entries()) await play(t, code, i + 1, what);
    await at(t, 170_000);
    const [ended] = await rounds(t);
    const byPlayer = new Map((await rows(t)).map(r => [r.playerId as string, r]));
    const { verdict, prices } = (await round(t, code)).result!;
    const locked = combo.filter(d => DOES[d].ends === "locked").length;
    // The combination is in both, so a failure names it.
    expect({
      combo, state: ended.state, onTime: ended.revealAt! - ended.captureEndsAt <= 81_501, // 80 s, then the flip
      entries: ids.map(id => [byPlayer.get(id)!.status, byPlayer.get(id)!.why]),
      prices: prices.length, absent: verdict.absent.length, kind: verdict.kind,
    }).toEqual({
      combo, state: "revealed", onTime: true, entries: combo.map(d => [DOES[d].ends, DOES[d].why]),
      prices: locked, absent: count - locked, kind: locked >= 2 ? "same" : "not_enough",
    });
    await at(t, 400_000);
    expect({ combo, rounds: await rounds(t) }).toEqual({ combo, rounds: [ended] });
  }
}, 120_000);
