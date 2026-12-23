import { expect, test } from "vitest";
import { sampleDates } from "../../shared/sampleDates";

const DAY = 86_400_000;
const from = (iso: string) => sampleDates(Date.parse(iso));

test.each([
  ["a Wednesday 21 days before one", "2026-12-23T10:00:00Z", "2027-01-13", "2027-01-14"],
  ["the day after waits for the next Wednesday", "2026-12-24T00:00:00Z", "2027-01-20", "2027-01-21"],
  ["a night over the end of a month", "2027-03-10T12:00:00Z", "2027-03-31", "2027-04-01"],
  ["a night over the end of a year", "2025-12-10T12:00:00Z", "2025-12-31", "2026-01-01"],
  ["a leap day", "2028-02-08T12:00:00Z", "2028-03-01", "2028-03-02"],
])("%s", (_, now, checkIn, checkOut) => {
  expect(from(now)).toEqual({ checkIn, checkOut });
});

test("the day changes at midnight UTC, wherever the server is", () => {
  expect(from("2026-12-23T23:59:59.999Z").checkIn).toBe("2027-01-13");
  expect(from("2026-12-24T00:00:00.000Z").checkIn).toBe("2027-01-20");
});

test("every day for two years: one night, on the first Wednesday at least 21 days ahead", () => {
  for (let i = 0, now = Date.parse("2026-12-01T15:00:00Z"); i < 731; i++, now += DAY) {
    const { checkIn, checkOut } = sampleDates(now);
    const first = Date.parse(checkIn);
    const ahead = (first - Date.parse(new Date(now).toISOString().slice(0, 10))) / DAY;
    expect(new Date(first).getUTCDay()).toBe(3);
    expect(ahead).toBeGreaterThanOrEqual(21);
    expect(ahead).toBeLessThan(28);
    expect(Date.parse(checkOut) - first).toBe(DAY);
  }
});
