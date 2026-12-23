import { afterEach, describe, expect, test, vi } from "vitest";
import { BEAT_MS, PHONES, beatAt } from "../../src/ring/beat";
import { litPhones } from "../../src/ring/Dial";
import { ringSpots } from "../../src/ring/geometry";

const beat = 176_000_000 * BEAT_MS;

afterEach(() => vi.useRealTimers());

describe("what the ring shows", () => {
  test("two devices asking at the same time see the same phones", () => {
    const moments = Array.from({ length: 300 }, (_, i) => beat + i * 137);
    const seenOn = (deviceClock: string) => {
      vi.useFakeTimers({ now: new Date(deviceClock) });
      return moments.map(beatAt);
    };
    expect(seenOn("2026-12-23T10:00:00Z")).toEqual(seenOn("2031-01-01T03:21:07Z"));
  });

  test("every phone has arrived and is face down just before the turn", () => {
    expect(beatAt(beat - 1)).toMatchObject({ turn: 0, present: PHONES });
  });

  test("the turn starts on the ten-second mark and is over within 0.6 s", () => {
    expect(beatAt(beat).turn).toBe(0);
    expect(beatAt(beat + 300).turn).toBeGreaterThan(0.5);
    expect(beatAt(beat + 600).turn).toBe(1);
  });

  test("phones arrive one at a time, in order", () => {
    let last = 0;
    for (let ms = 4_500; ms < BEAT_MS; ms += 16) {
      const { present } = beatAt(beat + ms);
      expect(present - last).toBeGreaterThanOrEqual(0);
      expect(present - last).toBeLessThanOrEqual(1);
      last = present;
    }
    expect(last).toBe(PHONES);
  });

  test("some phones have the lower price, never most of them", () => {
    for (let i = 0; i < 200; i++) {
      const { lower } = beatAt(beat + i * BEAT_MS + 1_000);
      expect(lower.size).toBeGreaterThan(0);
      expect(lower.size).toBeLessThan(PHONES / 2);
      for (const phone of lower) expect(phone).toBeLessThan(PHONES);
    }
  });
});

describe("where the phones stand", () => {
  test.each([
    [1280, 780, 2.6],
    [380, 760, 6],
    [350, 560, 6],
  ])("%s by %s: inside the box and evenly spaced", (width, height, squareness) => {
    const spots = ringSpots(width, height, PHONES, squareness);
    expect(spots).toHaveLength(PHONES);
    const gaps = spots.map((spot, i) => {
      const next = spots[(i + 1) % PHONES]!;
      return Math.hypot(next.x - spot.x, next.y - spot.y);
    });
    const middle = gaps.toSorted((a, b) => a - b)[PHONES / 2]!;
    for (const gap of gaps) expect(Math.abs(gap - middle) / middle).toBeLessThan(0.2);
    for (const { x, y } of spots) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(width);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThanOrEqual(height);
    }
  });

  test("the first phone is at the top and points down", () => {
    const [first] = ringSpots(400, 400, PHONES);
    expect(first!.x).toBeCloseTo(200);
    expect(first!.y).toBeCloseTo(0);
    expect(first!.angle).toBeCloseTo(Math.PI / 2);
  });
});

describe("the clock", () => {
  test("starts full, loses a phone at a time, and is empty exactly at zero", () => {
    expect(litPhones(90_000, 90_000)).toBe(PHONES);
    expect(litPhones(45_000, 90_000)).toBe(30);
    expect(litPhones(1, 90_000)).toBe(1);
    expect(litPhones(0, 90_000)).toBe(0);
  });

  test("a clock that is early or late stays in range", () => {
    expect(litPhones(95_000, 90_000)).toBe(PHONES);
    expect(litPhones(-3_000, 90_000)).toBe(0);
  });
});
