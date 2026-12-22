import { expect, test } from "vitest";
import { clockOffset } from "../../shared/clock";

const go = Date.UTC(2026, 11, 28, 7, 14, 50);

test.each([
  ["8:14", 60, 0], ["08:16", 60, 2], ["12:44 PM", 330, 0], ["20:14", 60, 0], ["8:40", 60, 26],
])("%s at UTC+%i min is %i from GO", (clock, tz, minutes) => expect(clockOffset(clock, tz, go)).toBe(minutes));

test("wraps to the nearer side of 12 hours", () => {
  expect(clockOffset("2:14", 60, go)).toBe(360);
  expect(clockOffset("2:15", 60, go)).toBe(-359);
});

test.each(["25:99", "abc", "", "8:60", "13:00 PM", "8.14"])("%j is unreadable", clock =>
  expect(clockOffset(clock, 60, go)).toBeNaN());
