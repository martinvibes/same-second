import { afterEach, expect, test, vi } from "vitest";
import { api } from "../../convex/_generated/api";
import { initTest } from "./setup";

afterEach(() => vi.useRealTimers());

test("now is the server's clock, read afresh on every call", async () => {
  vi.useFakeTimers();
  const t = initTest();
  vi.setSystemTime(new Date("2026-12-23T10:00:00Z"));
  expect(await t.mutation(api.time.now, {})).toBe(Date.UTC(2026, 11, 23, 10));
  vi.setSystemTime(new Date("2026-12-23T10:00:05Z"));
  expect(await t.mutation(api.time.now, {})).toBe(Date.UTC(2026, 11, 23, 10, 0, 5));
});
