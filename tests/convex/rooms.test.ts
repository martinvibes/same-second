import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api, components } from "../../convex/_generated/api";
import type { Target } from "../../shared/types";
import { rateLimiter } from "../../convex/buckets";
import { sha256 } from "../../convex/players";
import { initTest } from "./setup";

// Only the clock moves: no timer is run, so nothing is disconnected behind a test's back.
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-23T10:00:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
const later = (ms: number) => vi.setSystemTime(Date.now() + ms);
/** Lets the counts that are made a moment later be made. */
async function settled(t: ReturnType<typeof initTest>) {
  for (let i = 0; i < 10; i++) {
    vi.advanceTimersByTime(100);
    await t.finishInProgressScheduledFunctions();
  }
}
const MINUTE = 60_000, HOUR = 60 * MINUTE;

const ride: Target = { kind: "ride", app: "uber", appName: "Uber", pickup: "7 Secret Street", dropoff: "Airport", option: "UberX" };
const key = (n: number) => n.toString(16).padStart(64, "a");
const person = (n: number, nickname = `P${n}`) => ({ nickname, device: "phone" as const, tzOffsetMin: 60, playerKey: key(n) });
const TOO_MANY = { problem: "Too many tries. Wait a minute and try again." };
const TOO_MANY_ROOMS = { problem: "Too many rooms opened. Try again in a few minutes." };

type T = ReturnType<typeof initTest>;
async function open(t: T, n = 1) {
  const result = await t.mutation(api.rooms.create, { target: ride, ...person(n) });
  if (!("code" in result)) throw new Error(result.problem);
  return result.code;
}
const join = (t: T, code: string, n: number, nickname?: string) =>
  t.mutation(api.rooms.join, { code, ...person(n, nickname) });
const peek = (t: T, code: string, n: number) => t.mutation(api.rooms.peek, { code, playerKey: key(n) });
const view = (t: T, code: string, n: number) => t.query(api.rooms.view, { code, playerKey: key(n) });
const beat = (t: T, code: string, n: number, sessionId = "tab") =>
  t.mutation(api.presence.heartbeat, { code, playerKey: key(n), sessionId });
const takeHost = (t: T, code: string, n: number) => t.mutation(api.rooms.takeHost, { code, playerKey: key(n) });
const remove = (t: T, code: string, n: number, playerId: string) =>
  t.mutation(api.rooms.removePlayer, { code, playerKey: key(n), playerId: playerId as never });
async function joined(t: T, code: string, n: number, nickname?: string) {
  const result = await join(t, code, n, nickname);
  if (!("playerId" in result)) throw new Error(result.problem);
  return result.playerId;
}
const wrong = (code: string) => code === "0000" ? "0001" : "0000";

test("creating gives 4 digits and a room with its host", async () => {
  const t = initTest();
  const code = await open(t);
  expect(code).toMatch(/^\d{4}$/);
  const room = await view(t, code, 1);
  expect(room).toMatchObject({
    code, target: ride, isSample: false, isHost: true,
    players: [{ nickname: "P1", device: "phone", isHost: true, here: false }],
  });
  expect(room!.meId).toBe(room!.players[0].playerId);
});

test("a code keeps its leading zeros and is never one a live room has", async () => {
  const t = initTest();
  const random = vi.spyOn(Math, "random").mockReturnValue(0.0007);
  expect(await open(t)).toBe("0007");
  random.mockReturnValueOnce(0.0007).mockReturnValue(0.5);
  expect(await open(t, 2)).toBe("5000");
  random.mockReturnValue(0.5);
  expect(await t.mutation(api.rooms.create, { target: ride, ...person(3) }))
    .toEqual({ problem: "Every code is in use. Try again in a minute." });
});

test("an expired room is gone, and its code goes to the newest room", async () => {
  const t = initTest();
  vi.spyOn(Math, "random").mockReturnValue(0.1234);
  const code = await open(t);
  later(24 * HOUR - 1);
  expect(await peek(t, code, 9)).toMatchObject({ found: true, open: false });
  later(1);
  expect(await peek(t, code, 9)).toEqual({ found: false });
  expect(await join(t, code, 1)).toEqual({ problem: "No room has that code." });

  expect(await open(t, 2)).toBe(code);
  expect(await peek(t, code, 9)).toMatchObject({ found: true, open: true });
  await joined(t, code, 3);
  expect((await view(t, code, 3))!.players.map(p => p.nickname)).toEqual(["P2", "P3"]);
  expect(await view(t, code, 1)).toBeNull();
});

test("the target is checked and stored clean", async () => {
  const t = initTest();
  const make = (target: Target) => t.mutation(api.rooms.create, { target, ...person(1) });
  expect(await make({ ...ride, pickup: " " })).toEqual({ problem: expect.stringContaining("pickup") });
  const result = await make({ ...ride, appName: "Fake", pickup: " Station " });
  expect(await view(t, (result as { code: string }).code, 1))
    .toMatchObject({ isSample: false, target: { appName: "Uber", pickup: "Station" } });
});

test("joining twice with one key is one shopper", async () => {
  const t = initTest();
  const code = await open(t);
  const first = await joined(t, code, 2, "Tobi");
  expect(await joined(t, code, 2, "Other name")).toBe(first);
  const room = await view(t, code, 2);
  expect(room).toMatchObject({ isHost: false, meId: first });
  expect(room!.players.map(p => p.nickname)).toEqual(["P1", "Tobi"]);
});

test("the 13th player is told the room is full, and those inside can still come back", async () => {
  const t = initTest();
  const code = await open(t);
  for (let n = 2; n <= 12; n++) {
    await joined(t, code, n);
  }
  expect(await join(t, code, 13)).toEqual({ problem: "This room is full." });
  expect(await peek(t, code, 13)).toEqual(
    { found: true, kind: "ride", appName: "Uber", open: false, shut: "This room is full.", removed: false });
  expect(await join(t, code, 12)).toHaveProperty("playerId");
});

test("new people can join for 2 hours, and those inside can always come back", async () => {
  const t = initTest();
  const code = await open(t);
  later(2 * HOUR - 1);
  const id = await joined(t, code, 2);
  expect(await peek(t, code, 3)).toEqual({ found: true, kind: "ride", appName: "Uber", open: true, shut: null, removed: false });
  later(1);
  expect(await peek(t, code, 3)).toMatchObject({ open: false, shut: "This room has stopped taking new people." });
  expect(await join(t, code, 3)).toEqual({ problem: "This room has stopped taking new people." });
  expect(await join(t, code, 2)).toEqual({ playerId: id });
});

test("nicknames are cleaned, cut to 20 and never split an emoji", async () => {
  const t = initTest();
  const code = await open(t);
  const names = async () => (await view(t, code, 1))!.players.map(p => p.nickname);
  await joined(t, code, 2, "  A\u202Enn\u0007a \t\n  Lee\u2067 ");
  await joined(t, code, 3, "abcdefghijklmnopqrstuvwxyz");
  await joined(t, code, 4, "a".repeat(19) + "👨‍👩‍👧" + "tail");
  await joined(t, code, 5, "Zed" + "\u0301".repeat(500));
  await joined(t, code, 6, "👍".repeat(25));
  expect(await names()).toEqual(["P1", "Anna Lee", "abcdefghijklmnopqrst", "a".repeat(19) + "👨‍👩‍👧", "Ze", "👍".repeat(20)]);
  for (const empty of ["", "   ", "\u202E\u0000"])
    expect(await join(t, code, 7, empty)).toEqual({ problem: "Type a nickname." });
  expect(await t.mutation(api.rooms.create, { target: ride, ...person(8, " ") }))
    .toEqual({ problem: "Type a nickname." });
});

test("two people in a room can't share a nickname", async () => {
  const t = initTest();
  const code = await open(t);
  await joined(t, code, 2, "Tobi");
  expect(await join(t, code, 3, " tOBI "))
    .toEqual({ problem: "Someone here is already called Tobi. Pick another name." });
});

test("12 people on one Wi-Fi all get in at once, and can come back as often as they like", async () => {
  const t = initTest();
  const home = at(t, "203.0.113.7");
  const code = await open(home);
  for (let n = 2; n <= 12; n++) {
    expect(await peek(home, code, n)).toMatchObject({ open: true });
    await joined(home, code, n);
  }
  for (let i = 0; i < 5; i++) for (let n = 1; n <= 12; n++) expect(await join(home, code, n)).toHaveProperty("playerId");
});

test("one address can newly join 30 times a minute, however many keys it makes up", async () => {
  const t = initTest();
  const home = at(t, "203.0.113.7");
  const codes: string[] = [];
  for (let i = 0; i < 4; i++) codes.push(await open(t, 900 + i));
  for (let n = 0; n < 30; n++) await joined(home, codes[Math.floor(n / 10)], 100 + n);
  await settled(t);
  expect(await join(home, codes[3], 200)).toEqual(TOO_MANY);
  expect(await join(home, codes[0], 100)).toHaveProperty("playerId"); // already in
  expect(await join(at(t, "203.0.113.8"), codes[3], 200)).toHaveProperty("playerId");
  later(MINUTE);
  expect(await join(home, codes[3], 201)).toHaveProperty("playerId");
});

// Friends on one Wi-Fi join in the same second. If each join wrote their one shared count, all but one would
// have to start again, and a dozen at once cost some of them their connection.
test("friends joining at once don't wait for each other: their shared count is made a moment later", async () => {
  const t = initTest();
  const home = at(t, "203.0.113.7");
  const code = await open(t);
  const left = (count: number) => t.run(async ctx =>
    (await rateLimiter.check(ctx, "joinAddress", { key: await sha256("203.0.113.7"), count })).ok);
  await Promise.all(Array.from({ length: 11 }, (_, i) => joined(home, code, 2 + i)));
  expect(await left(30)).toBe(true); // not written by the joins themselves
  await settled(t);
  expect([await left(19), await left(21)]).toEqual([true, false]); // but all 11 are counted
});

test("a device that has joined too often doesn't use up its address", async () => {
  const t = initTest();
  const home = at(t, "203.0.113.7");
  const codes: string[] = [];
  for (let i = 0; i < 11; i++) codes.push(await open(t, 900 + i));
  for (const code of codes.slice(0, 10)) await joined(home, code, 2);
  for (let i = 0; i < 40; i++) expect(await join(home, codes[10], 2)).toEqual(TOO_MANY);
  await joined(home, codes[10], 3);
});

test("a room takes 60 people in all, those the host removed included, and lets the ones inside come back", async () => {
  const t = initTest();
  const code = await open(t);
  for (let n = 2; n <= 60; n++) {
    const id = await joined(t, code, n);
    if (n < 60) await remove(t, code, 1, id);
  }
  expect((await view(t, code, 1))!.players).toHaveLength(2);
  expect(await peek(t, code, 61)).toMatchObject({ found: true, open: false });
  expect(await join(t, code, 61)).toEqual({ problem: "This room has had 60 people. Open a new one." });
  expect(await join(t, code, 60)).toHaveProperty("playerId");
  expect(await join(t, code, 5)).toEqual({ problem: "The host removed you from this room." });
});

test("a badly formed key or time zone is thrown out", async () => {
  const t = initTest();
  const code = await open(t);
  for (const playerKey of ["short", "A".repeat(64), "g".repeat(64), "a".repeat(65)]) {
    await expect(t.mutation(api.rooms.join, { code, ...person(2), playerKey })).rejects.toThrow("key");
    await expect(t.query(api.rooms.view, { code, playerKey })).rejects.toThrow("key");
    await expect(t.mutation(api.rooms.peek, { code, playerKey })).rejects.toThrow("key");
  }
  for (const tzOffsetMin of [-721, 841, 1.5]) {
    await expect(t.mutation(api.rooms.join, { code, ...person(2), tzOffsetMin })).rejects.toThrow("time zone");
    await expect(t.mutation(api.rooms.create, { target: ride, ...person(2), tzOffsetMin }))
      .rejects.toThrow("time zone");
  }
  await expect(t.mutation(api.rooms.join, { code, ...person(2), tzOffsetMin: -720 })).resolves.toHaveProperty("playerId");
  await expect(t.mutation(api.rooms.join, { code, ...person(3), tzOffsetMin: 840 })).resolves.toHaveProperty("playerId");
});

test("only people in the room can see it", async () => {
  const t = initTest();
  const code = await open(t);
  expect(await view(t, code, 2)).toBeNull();
  expect(await view(t, wrong(code), 1)).toBeNull();
  expect(JSON.stringify(await peek(t, code, 2))).not.toContain("Secret");
});

test("a wrong code is counted: the 11th try is refused even when right, until a minute passes", async () => {
  const t = initTest();
  const code = await open(t);
  for (let i = 0; i < 5; i++) {
    expect(await peek(t, wrong(code), 2)).toEqual({ found: false });
    expect(await join(t, wrong(code), 2)).toEqual({ problem: "No room has that code." });
  }
  expect(await peek(t, code, 2)).toEqual(TOO_MANY);
  expect(await join(t, code, 2)).toEqual(TOO_MANY);
  expect(await peek(t, code, 3)).toMatchObject({ found: true });
  later(MINUTE);
  expect(await join(t, code, 2)).toHaveProperty("playerId");
});

test("right codes don't count, and people in the room skip the limits", async () => {
  const t = initTest();
  const code = await open(t);
  for (let i = 0; i < 15; i++) expect(await peek(t, code, 2)).toMatchObject({ found: true });
  const id = await joined(t, code, 2);
  for (let i = 0; i < 10; i++) await peek(t, wrong(code), 2);
  expect(await peek(t, code, 2)).toMatchObject({ found: true });
  expect(await join(t, code, 2)).toEqual({ playerId: id });
});

test("a device can open 10 rooms an hour", async () => {
  const t = initTest();
  for (let i = 0; i < 10; i++) await open(t);
  const again = () => t.mutation(api.rooms.create, { target: ride, ...person(1) });
  expect(await again()).toEqual(TOO_MANY_ROOMS);
  await open(t, 2);
  later(HOUR);
  expect(await again()).toHaveProperty("code");
});

test("a device can newly join 10 rooms a minute", async () => {
  const t = initTest();
  const codes: string[] = [];
  for (let i = 0; i < 11; i++) codes.push(await open(t, 100 + i));
  for (const code of codes.slice(0, 10)) await joined(t, code, 2);
  expect(await join(t, codes[10], 2)).toEqual(TOO_MANY);
  expect(await join(t, codes[10], 3)).toHaveProperty("playerId");
  later(MINUTE);
  expect(await join(t, codes[10], 2)).toHaveProperty("playerId");
});

test("presence says who is here and since when the host has been away", async () => {
  const t = initTest();
  const made = Date.now();
  const code = await open(t);
  later(1000);
  await joined(t, code, 2);
  expect((await view(t, code, 2))!.hostAwaySince).toBe(made);
  const tab = await beat(t, code, 1);
  await beat(t, code, 2);
  expect(await view(t, code, 2)).toMatchObject({ hostAwaySince: null, players: [{ here: true }, { here: true }] });
  later(5000);
  expect(await t.mutation(api.presence.disconnect, { sessionToken: tab!.sessionToken })).toBeNull();
  expect(await view(t, code, 2)).toMatchObject({ hostAwaySince: Date.now(), players: [{ here: false }, { here: true }] });
});

test("only players have a heartbeat, and one tab can move to another room", async () => {
  const t = initTest();
  const code = await open(t);
  const other = await open(t, 2);
  expect(await beat(t, code, 3)).toBeNull();
  expect(await beat(t, wrong(code), 3)).toBeNull();
  expect(await beat(t, code, 1, "same")).toHaveProperty("sessionToken");
  expect(await beat(t, other, 2, "same")).toHaveProperty("sessionToken");
  await expect(beat(t, code, 1, "x".repeat(65))).rejects.toThrow("tab");
  await expect(beat(t, code, 1, "")).rejects.toThrow("tab");
  expect(await beat(t, code, 1, "x".repeat(64))).toHaveProperty("sessionToken");
});

test("someone can take over 30 seconds after the host closes the tab", async () => {
  const t = initTest();
  const code = await open(t);
  await joined(t, code, 2);
  const tab = await beat(t, code, 1);
  await beat(t, code, 2);
  later(HOUR);
  expect(await takeHost(t, code, 2)).toEqual({ problem: "The host is still here." });
  await t.mutation(api.presence.disconnect, { sessionToken: tab!.sessionToken });
  later(29_000);
  expect(await takeHost(t, code, 2)).toEqual({ problem: "The host is still here." });
  later(1000);
  expect(await takeHost(t, code, 2)).toEqual({ ok: true });
  expect(await view(t, code, 2)).toMatchObject({ isHost: true, players: [{ isHost: false }, { isHost: true }] });
  expect(await view(t, code, 1)).toMatchObject({ isHost: false });
});

test("a host who never connected can be replaced 30 seconds after making the room", async () => {
  const t = initTest();
  const code = await open(t);
  await joined(t, code, 2);
  later(29_000);
  expect(await takeHost(t, code, 2)).toHaveProperty("problem");
  later(1000);
  expect(await takeHost(t, code, 2)).toEqual({ ok: true });
  await expect(takeHost(t, code, 3)).rejects.toThrow("not in this room");
});

test("only the host can remove someone, and they can't walk back in", async () => {
  const t = initTest();
  const code = await open(t);
  const hostId = (await view(t, code, 1))!.meId;
  const tobi = await joined(t, code, 2, "Tobi");
  const ann = await joined(t, code, 3, "Ann");
  await beat(t, code, 2);
  expect(await remove(t, code, 3, tobi)).toEqual({ problem: "Only the host can remove people." });
  expect(await remove(t, code, 1, hostId)).toEqual({ problem: "You can't remove yourself." });
  await expect(remove(t, code, 4, tobi)).rejects.toThrow("not in this room");
  expect(await remove(t, code, 1, tobi)).toEqual({ ok: true });
  expect(await remove(t, code, 1, tobi)).toEqual({ ok: true });

  const present = await t.run(async ctx => {
    const room = (await ctx.db.query("rooms").first())!;
    return ctx.runQuery(components.presence.public.listRoom, { roomId: room._id });
  });
  expect(present).toEqual([]); // only Tobi had connected
  expect(await view(t, code, 2)).toBeNull();
  expect(await beat(t, code, 2)).toBeNull();
  expect(await peek(t, code, 2)).toMatchObject({ removed: true });
  expect(await join(t, code, 2, "New")).toEqual({ problem: "The host removed you from this room." });
  expect((await view(t, code, 1))!.players.map(p => p.playerId)).toEqual([hostId, ann]);
  await expect(takeHost(t, code, 2)).rejects.toThrow("not in this room");
  // The name is free again, and the place too.
  await joined(t, code, 4, "Tobi");
  for (let n = 5; n <= 13; n++) await joined(t, code, n);
  expect((await view(t, code, 1))!.players).toHaveLength(12);
});

test("the host of one room can't remove someone from another", async () => {
  const t = initTest();
  const code = await open(t);
  const other = await open(t, 2);
  const stranger = await joined(t, other, 3);
  await expect(remove(t, code, 1, stranger)).rejects.toThrow("That person");
  expect(await view(t, other, 3)).not.toBeNull();
});

test("nothing returned holds a key or its hash, and only the hash is stored", async () => {
  const t = initTest();
  const hashes = await Promise.all([1, 2].map(async n => [...new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key(n))),
  )].map(b => b.toString(16).padStart(2, "0")).join("")));
  const created = await t.mutation(api.rooms.create, { target: ride, ...person(1) });
  const { code } = created as { code: string };
  const second = await join(t, code, 2);
  const returned = [
    created, second, await peek(t, code, 2), await view(t, code, 1), await view(t, code, 2),
    await beat(t, code, 1), await takeHost(t, code, 2), await remove(t, code, 1, (second as { playerId: string }).playerId),
  ];
  const text = JSON.stringify(returned);
  for (const secret of [key(1), key(2), ...hashes]) expect(text).not.toContain(secret);
  const stored = JSON.stringify(await t.run(ctx => ctx.db.query("players").collect()));
  expect(stored).toContain(hashes[0]);
  expect(stored).not.toContain(key(1));
});

// The same calls, made from one network address.
const at = (t: T, ip: string) => t.withRequestMetadata({ ip }) as unknown as T;
const tryCreate = (t: T, n: number) => t.mutation(api.rooms.create, { target: ride, ...person(n) });
async function guesses(t: T, code: string, device: number, count: number) {
  for (let i = 0; i < count; i++) expect(await peek(t, wrong(code), device)).toEqual({ found: false });
}

test("one address gets 30 wrong codes a minute, however many keys it makes up", async () => {
  const t = initTest();
  const code = await open(t);
  const home = at(t, "203.0.113.7");
  for (let device = 10; device < 13; device++) await guesses(home, code, device, 10);
  expect(await peek(home, code, 20)).toEqual(TOO_MANY);
  expect(await join(home, code, 21)).toEqual(TOO_MANY);
  expect(await peek(at(t, "203.0.113.8"), code, 20)).toMatchObject({ found: true });
  later(MINUTE);
  expect(await peek(home, code, 20)).toMatchObject({ found: true });
});

test("a blocked device's tries don't count against its address", async () => {
  const t = initTest();
  const code = await open(t);
  const home = at(t, "203.0.113.7");
  await guesses(home, code, 10, 10);
  for (let i = 0; i < 40; i++) expect(await peek(home, wrong(code), 10)).toEqual(TOO_MANY);
  await guesses(home, code, 11, 10);
  await guesses(home, code, 12, 10);
});

test("a blocked address's tries don't count against everyone", async () => {
  const t = initTest();
  const code = await open(t);
  const home = at(t, "203.0.113.7");
  for (let device = 10; device < 13; device++) await guesses(home, code, device, 10);
  for (let i = 0; i < 700; i++) expect(await peek(home, wrong(code), 100 + i)).toEqual(TOO_MANY);
  for (let i = 0; i < 400; i++) await guesses(at(t, `198.51.100.${i % 20}`), code, 1000 + i, 1);
}, 30_000);

test("everyone together gets about 600 wrong codes a minute", async () => {
  // The limiter picks shards at random, and now and then left a token behind. So: the same picks every run.
  let seed = 1;
  vi.spyOn(Math, "random").mockImplementation(() => (seed = seed * 48_271 % 2_147_483_647) / 2_147_483_647);
  const t = initTest();
  const code = await open(t);
  await joined(t, code, 2);
  let answered = 0, refused = 0;
  // 30 from each address. Carries on past the first refusal to empty every shard.
  for (let i = 0; refused < 300; i++) {
    const result = await peek(at(t, `198.51.100.${Math.floor(i / 30)}`), wrong(code), 100 + i);
    if ("problem" in result) refused++; else if (!refused) answered++;
  }
  expect(answered).toBeGreaterThan(450);
  expect(answered).toBeLessThanOrEqual(600);
  expect(await peek(at(t, "203.0.113.7"), code, 5000)).toEqual(TOO_MANY);
  expect(await join(t, code, 2)).toHaveProperty("playerId");
  later(MINUTE);
  expect(await peek(at(t, "203.0.113.7"), code, 5000)).toMatchObject({ found: true });
}, 30_000);

test("one address can open 60 rooms an hour, and its refused tries don't count against everyone", async () => {
  const t = initTest();
  const home = at(t, "203.0.113.7");
  for (let n = 0; n < 60; n++) expect(await tryCreate(home, 100 + Math.floor(n / 10))).toHaveProperty("code");
  for (let n = 0; n < 300; n++) expect(await tryCreate(home, 1000 + n)).toEqual(TOO_MANY_ROOMS);
  for (let n = 0; n < 150; n++) expect(await tryCreate(at(t, `198.51.100.${n % 5}`), 2000 + n)).toHaveProperty("code");
}, 30_000);

test("everyone together can open about 300 rooms an hour, so codes can't run out", async () => {
  const t = initTest();
  let made = 0;
  while (made <= 300 && "code" in await tryCreate(at(t, `198.51.100.${Math.floor(made / 60)}`), 100 + made)) made++;
  expect(made).toBeGreaterThan(220);
  expect(made).toBeLessThanOrEqual(300);
  later(HOUR);
  expect(await tryCreate(at(t, "203.0.113.7"), 5000)).toHaveProperty("code");
}, 30_000);

test("an IPv6 address counts with everything one home can be given", async () => {
  const t = initTest();
  const code = await open(t);
  const oneHome = ["2001:db8:1:200::1", "2001:0DB8:0001:0201:aaaa:bbbb:cccc:dddd", "2001:db8:1:2ff:ffff::9"];
  for (const [i, ip] of oneHome.entries()) await guesses(at(t, ip), code, 10 + i, 10);
  expect(await peek(at(t, "2001:db8:1:277::77"), code, 20)).toEqual(TOO_MANY);
  expect(await peek(at(t, "2001:db8:1:300::1"), code, 20)).toMatchObject({ found: true });
});

test("IPv4 written the IPv6 way is still one address each", async () => {
  const t = initTest();
  const code = await open(t);
  for (let device = 10; device < 13; device++) await guesses(at(t, "::ffff:203.0.113.7"), code, device, 10);
  expect(await peek(at(t, "203.0.113.7"), code, 20)).toEqual(TOO_MANY);
  expect(await peek(at(t, "::ffff:203.0.113.8"), code, 20)).toMatchObject({ found: true });
});

test("the address itself is never stored", async () => {
  const t = initTest();
  const code = await open(at(t, "203.0.113.7"));
  await guesses(at(t, "203.0.113.7"), code, 10, 1);
  const stored = JSON.stringify(await t.run(async ctx => [
    await ctx.db.query("rooms").collect(), await ctx.db.query("players").collect(),
  ]));
  expect(stored).not.toContain("203.0.113.7");
  const keys = await t.run(ctx => ctx.runQuery(components.rateLimiter.lib.getValue, {
    name: "wrongCodeAddress", key: "203.0.113.7", config: { kind: "token bucket", rate: 30, period: MINUTE },
  }));
  expect(keys.value).toBe(30); // nothing is kept under the address as written
});

test("with ADDRESS_SECRET set, a stored hash can't be matched to an address without it", async () => {
  const t = initTest();
  const code = await open(t);
  const counted = async (key: string) => (await t.run(ctx => ctx.runQuery(components.rateLimiter.lib.getValue, {
    name: "wrongCodeAddress", key, config: { kind: "token bucket", rate: 30, period: MINUTE },
  }))).value;
  const plain = await sha256("203.0.113.7");
  vi.stubEnv("ADDRESS_SECRET", "one");
  await guesses(at(t, "203.0.113.7"), code, 10, 10);
  expect(await counted(plain)).toBe(30); // nothing under the hash anyone could work out
  await guesses(at(t, "203.0.113.7"), code, 11, 10);
  await guesses(at(t, "203.0.113.7"), code, 12, 10);
  expect(await peek(at(t, "203.0.113.7"), code, 20)).toEqual(TOO_MANY); // and still one address
  expect(await peek(at(t, "203.0.113.8"), code, 20)).toMatchObject({ found: true });
  vi.stubEnv("ADDRESS_SECRET", "two");
  expect(await peek(at(t, "203.0.113.7"), code, 20)).toMatchObject({ found: true }); // another secret, another hash
  vi.stubEnv("ADDRESS_SECRET", "");
  await guesses(at(t, "203.0.113.7"), code, 10, 0);
  await peek(at(t, "203.0.113.7"), wrong(code), 21);
  expect(await counted(plain)).toBe(29);
});

async function hostAndTwo(t: T) {
  const code = await open(t);
  await joined(t, code, 2);
  await joined(t, code, 3);
  return code;
}

test.each([
  ["B's connection dropped too", true],
  ["B never connected", false],
])("a new host isn't replaced at once: %s", async (_, connected) => {
  const t = initTest();
  const code = await hostAndTwo(t);
  const host = await beat(t, code, 1);
  const b = connected ? await beat(t, code, 2) : null;
  await t.mutation(api.presence.disconnect, { sessionToken: host!.sessionToken });
  if (b) await t.mutation(api.presence.disconnect, { sessionToken: b.sessionToken });
  later(MINUTE);
  expect(await takeHost(t, code, 2)).toEqual({ ok: true });
  expect(await view(t, code, 3)).toMatchObject({ hostAwaySince: Date.now() });
  later(29_000);
  expect(await takeHost(t, code, 3)).toEqual({ problem: "The host is still here." });
  later(1000);
  expect(await takeHost(t, code, 3)).toEqual({ ok: true });
});

test("a host who drops out without a word is gone after 25 seconds, and replaceable 30 later", async () => {
  const t = initTest();
  const code = await open(t);
  await joined(t, code, 2);
  await beat(t, code, 1);
  const pass = async (seconds: number) => {
    for (let i = 0; i < seconds; i++) {
      vi.advanceTimersByTime(1000);
      await t.finishInProgressScheduledFunctions();
    }
  };
  await pass(20);
  expect(await view(t, code, 2)).toMatchObject({ hostAwaySince: null });
  await pass(7);
  const since = (await view(t, code, 2))!.hostAwaySince!;
  expect(Date.now() - since).toBeLessThanOrEqual(2000);
  await pass(28);
  expect(await takeHost(t, code, 2)).toEqual({ problem: "The host is still here." });
  await pass(3);
  expect(await takeHost(t, code, 2)).toEqual({ ok: true });
});

test("one player gets 120 heartbeats a minute, so they can always be removed", async () => {
  const t = initTest();
  const code = await open(t);
  const tobi = await joined(t, code, 2);
  for (let i = 0; i < 120; i++) await beat(t, code, 2, `tab-${i}`);
  await expect(beat(t, code, 2, "one-more")).rejects.toThrow("Too many heartbeats");
  expect(await beat(t, code, 1)).toHaveProperty("sessionToken");
  expect(await remove(t, code, 1, tobi)).toEqual({ ok: true });
  later(MINUTE);
  expect(await beat(t, code, 1)).toHaveProperty("sessionToken");
});

test("removing someone who never connected says nothing in the logs", async () => {
  const t = initTest();
  const code = await open(t);
  const tobi = await joined(t, code, 2);
  const warn = vi.spyOn(console, "warn");
  expect(await remove(t, code, 1, tobi)).toEqual({ ok: true });
  expect(warn).not.toHaveBeenCalled();
});

test.each(["\u200b", "\u3164", "\u00ad\u2060", "\u2800 \u200b", "\ufe0f"])("a nickname that looks blank (%j) is refused", async name => {
  const t = initTest();
  const code = await open(t);
  expect(await join(t, code, 2, name)).toEqual({ problem: "Type a nickname." });
  expect(await tryCreate(t, 1)).toHaveProperty("code");
  expect(await t.mutation(api.rooms.create, { target: ride, ...person(3, name) }))
    .toEqual({ problem: "Type a nickname." });
});

test.each(["Tobi\u200b", "To\u2060bi", "To\u00adbi", "\u3164tobi", "Tobi \u200b", "TOBI\u2800"])(
  "%j can't sit next to Tobi", async name => {
    const t = initTest();
    const code = await open(t);
    await joined(t, code, 2, "Tobi");
    expect(await join(t, code, 3, name)).toEqual({ problem: "Someone here is already called Tobi. Pick another name." });
  });

test("an emoji made of several parts keeps its joiners", async () => {
  const t = initTest();
  const code = await open(t);
  await joined(t, code, 2, "👨\u200d👩\u200d👧");
  expect((await view(t, code, 1))!.players[1].nickname).toBe("👨\u200d👩\u200d👧");
});
