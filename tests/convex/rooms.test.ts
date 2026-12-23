import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api, components } from "../../convex/_generated/api";
import type { Target } from "../../shared/types";
import { initTest } from "./setup";

// Only the clock moves: no timer is run, so nothing is disconnected behind a test's back.
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-23T10:00:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});
const later = (ms: number) => vi.setSystemTime(Date.now() + ms);
const MINUTE = 60_000, HOUR = 60 * MINUTE;

const ride: Target = { kind: "ride", app: "uber", appName: "Uber", pickup: "7 Secret Street", dropoff: "Airport", option: "UberX" };
const key = (n: number) => n.toString(16).padStart(64, "a");
const person = (n: number, nickname = `P${n}`) => ({ nickname, device: "phone" as const, tzOffsetMin: 60, playerKey: key(n) });
const TOO_MANY = { problem: "Too many tries. Wait a minute and try again." };

type T = ReturnType<typeof initTest>;
async function open(t: T, n = 1) {
  const result = await t.mutation(api.rooms.create, { target: ride, isSample: false, ...person(n) });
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
  expect(await t.mutation(api.rooms.create, { target: ride, isSample: false, ...person(3) }))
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
  const make = (target: Target) => t.mutation(api.rooms.create, { target, isSample: true, ...person(1) });
  expect(await make({ ...ride, pickup: " " })).toEqual({ problem: expect.stringContaining("pickup") });
  const result = await make({ ...ride, appName: "Fake", pickup: " Station " });
  expect(await view(t, (result as { code: string }).code, 1))
    .toMatchObject({ isSample: true, target: { appName: "Uber", pickup: "Station" } });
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
  expect(await join(t, code, 13)).toEqual({ problem: "This room is full" });
  expect(await peek(t, code, 13)).toEqual({ found: true, kind: "ride", appName: "Uber", open: false });
  expect(await join(t, code, 12)).toHaveProperty("playerId");
});

test("new people can join for 2 hours, and those inside can always come back", async () => {
  const t = initTest();
  const code = await open(t);
  later(2 * HOUR - 1);
  const id = await joined(t, code, 2);
  expect(await peek(t, code, 3)).toEqual({ found: true, kind: "ride", appName: "Uber", open: true });
  later(1);
  expect(await peek(t, code, 3)).toMatchObject({ open: false });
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
  expect(await t.mutation(api.rooms.create, { target: ride, isSample: false, ...person(8, " ") }))
    .toEqual({ problem: "Type a nickname." });
});

test("two people in a room can't share a nickname", async () => {
  const t = initTest();
  const code = await open(t);
  await joined(t, code, 2, "Tobi");
  expect(await join(t, code, 3, " tOBI "))
    .toEqual({ problem: "Someone here is already called Tobi. Pick another name." });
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
    await expect(t.mutation(api.rooms.create, { target: ride, isSample: false, ...person(2), tzOffsetMin }))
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

test("everyone together gets 60 wrong codes a minute", async () => {
  const t = initTest();
  const code = await open(t);
  await joined(t, code, 2);
  for (let i = 0; i < 60; i++) expect(await peek(t, wrong(code), 100 + Math.floor(i / 10))).toEqual({ found: false });
  expect(await peek(t, code, 200)).toEqual(TOO_MANY);
  expect(await join(t, code, 200)).toEqual(TOO_MANY);
  expect(await join(t, code, 2)).toHaveProperty("playerId");
  later(MINUTE);
  expect(await peek(t, code, 200)).toMatchObject({ found: true });
});

test("a device can open 10 rooms an hour", async () => {
  const t = initTest();
  for (let i = 0; i < 10; i++) await open(t);
  const again = () => t.mutation(api.rooms.create, { target: ride, isSample: false, ...person(1) });
  expect(await again()).toEqual(TOO_MANY);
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
  const created = await t.mutation(api.rooms.create, { target: ride, isSample: false, ...person(1) });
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
