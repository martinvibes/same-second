import { afterEach, beforeEach, expect, test, vi } from "vitest";

// A fresh module each time: what it keeps in memory lasts one visit.
const visit = () => {
  vi.resetModules();
  return import("../../src/lib/identity");
};
const KEY = /^[0-9a-f]{64}$/;

function fakeStorage(start: Record<string, string> = {}) {
  const items = new Map(Object.entries(start));
  return {
    items,
    getItem: (slot: string) => items.get(slot) ?? null,
    setItem: (slot: string, value: string) => void items.set(slot, value),
  };
}
const full = (start?: Record<string, string>) => ({
  ...fakeStorage(start),
  setItem: () => { throw new DOMException("full", "QuotaExceededError"); },
});
// Strict settings throw on merely reaching for localStorage.
const block = () => Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  get: () => { throw new DOMException("blocked", "SecurityError"); },
});

const realStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
const realZone = process.env.TZ;
let storage: ReturnType<typeof fakeStorage>;
beforeEach(() => {
  storage = fakeStorage();
  vi.stubGlobal("localStorage", storage);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  if (realStorage) Object.defineProperty(globalThis, "localStorage", realStorage);
  if (realZone === undefined) delete process.env.TZ;
  else process.env.TZ = realZone;
});

test("the key is 32 random bytes, made once and kept", async () => {
  const random = vi.spyOn(crypto, "getRandomValues");
  const first = (await visit()).getPlayerKey();
  expect(first).toMatch(KEY);
  expect((random.mock.calls[0]![0] as Uint8Array).byteLength).toBe(32);
  expect(storage.items.get("same-second:key")).toBe(first);
  expect((await visit()).getPlayerKey()).toBe(first);
  expect(random).toHaveBeenCalledTimes(1);
  random.mockRestore();
});

test.each(["", "abc", "A".repeat(64), "g".repeat(64), "a".repeat(65)])("replaces the damaged key %j", async damaged => {
  storage.items.set("same-second:key", damaged);
  const key = (await visit()).getPlayerKey();
  expect(key).toMatch(KEY);
  expect(key).not.toBe(damaged);
  expect(storage.items.get("same-second:key")).toBe(key);
});

test("storage blocked: key and nickname last for the visit", async () => {
  block();
  const me = await visit();
  const key = me.getPlayerKey();
  expect(key).toMatch(KEY);
  expect(me.getPlayerKey()).toBe(key);
  expect(me.getNickname()).toBe("");
  me.rememberNickname("Ada");
  expect(me.getNickname()).toBe("Ada");
});

test("storage full: a damaged key is still replaced, once", async () => {
  vi.stubGlobal("localStorage", full({ "same-second:key": "nonsense", "same-second:name": "Old" }));
  const me = await visit();
  const key = me.getPlayerKey();
  expect(key).toMatch(KEY);
  expect(me.getPlayerKey()).toBe(key);
  expect(me.getNickname()).toBe("Old");
  me.rememberNickname("New");
  expect(me.getNickname()).toBe("New");
});

test("the nickname is kept between visits", async () => {
  (await visit()).rememberNickname("Ada");
  expect(storage.items.get("same-second:name")).toBe("Ada");
  expect((await visit()).getNickname()).toBe("Ada");
});

test("a nickname nobody could see is neither kept nor given back", async () => {
  storage.items.set("same-second:name", " \u200b ");
  const me = await visit();
  expect(me.getNickname()).toBe("");
  storage.items.set("same-second:name", "Ada");
  me.rememberNickname("   ");
  expect(me.getNickname()).toBe("Ada");
});

test.each([
  ["Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148", 5, "phone"],
  ["Mozilla/5.0 (Linux; Android 10; K) Mobile Safari/537.36", 5, "phone"],
  ["Mozilla/5.0 (Linux; Android 10; K) Safari/537.36", 5, "phone"], // Android tablet
  ["Mozilla/5.0 (iPad; CPU OS 12_0 like Mac OS X)", 5, "phone"],
  ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15", 5, "phone"], // iPad today
  ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15", 0, "laptop"],
  ["Mozilla/5.0 (Windows NT 10.0; Win64; x64)", 10, "laptop"], // touch screen laptop
  ["Mozilla/5.0 (X11; Linux x86_64)", 0, "laptop"],
])("%s with %i touch points is a %s", async (userAgent, maxTouchPoints, kind) => {
  vi.stubGlobal("navigator", { userAgent, maxTouchPoints });
  expect((await visit()).deviceKind()).toBe(kind);
});

test.each([
  ["Africa/Lagos", 60],
  ["America/New_York", -300],
  ["Asia/Kathmandu", 345],
])("%s is %i minutes east of UTC in winter", async (zone, offset) => {
  process.env.TZ = zone;
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2027-01-15T12:00:00Z"));
  expect((await visit()).tzOffsetMin()).toBe(offset);
});
