import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { Recording } from "../../src/components/Replay";
import { reportError } from "../../src/lib/sentry";
import { Home } from "../../src/pages/Home";
import { clearServer, queries } from "./queries";

vi.mock("convex/react", async () => (await import("./queries")).convexReact);
vi.mock("../../src/lib/convex", () => ({ convex: { url: "https://test.invalid" } }));
vi.mock("../../src/lib/serverClock", async () => (await import("./room")).serverClock);
vi.mock("../../src/lib/sentry", () => ({ reportError: vi.fn<() => void>() }));
vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null); // jsdom can't draw

const recorded = (over: Partial<Recording> = {}): Recording => ({
  appName: "Uber", option: "Comfort", date: "2031-02-03", revealMs: 21_500, leftOut: 0,
  prices: [
    { name: "Phone 1", amountMinor: 980000, lockedMs: 12_300, lowest: true },
    { name: "Laptop", amountMinor: 1240000, lockedMs: 20_000, lowest: false },
  ],
  verdict: { kind: "different", currency: "NGN", gapMinor: 260000, gapPct: 26.5 }, ...over,
});
const LOOP = 21_500 + 8_000;

const movement = (allowed: boolean) =>
  vi.stubGlobal("matchMedia", () => ({ matches: !allowed, addEventListener() {}, removeEventListener() {} }));

beforeEach(() => {
  vi.useFakeTimers();
  movement(true);
});
afterEach(() => {
  cleanup();
  clearServer();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const show = (recording: Recording | null | undefined) => {
  queries["recordings:current"] = recording;
  return render(<Home />);
};

const line = () => document.querySelector(".replay-line")!.textContent;
const lockedIn = () => [...document.querySelectorAll(".replay li.in")].map(li => li.textContent!.replace(/^\D?[\d,]+/, ""));
const flipped = () => document.querySelector(".replay .turned") !== null;
const caption = () => document.querySelector(".replay figcaption")!.textContent!;

test.each([[null], [undefined]])("with %s for a recording, the home page is as it was", recording => {
  const { container } = show(recording);
  expect(container.querySelector(".replay, figure")).toBeNull();
  expect(container.textContent).not.toContain("Recorded");
});

test("while one plays, nothing asks for the phone", () => {
  show(recorded());
  expect(document.body.textContent).not.toContain("on your phone too");
});

test("if the recording can't be had, the rest of the home page is still there, and it's reported", () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  queries["recordings:current"] = new Error("made up");
  const { container } = render(<Home />);
  screen.getByRole("heading", { level: 1, name: "Same ride. Same second. Who’s paying more?" });
  screen.getByRole("link", { name: "Start a round" });
  screen.getByRole("heading", { name: "How a round works" });
  expect(container.querySelector(".replay")).toBeNull();
  expect(container.textContent).not.toContain("stopped working");
  expect(reportError).toHaveBeenCalledOnce();
});

describe("the replay", () => {
  test("opens just before the flip, then plays the round from GO by its own times, over and over", async () => {
    show(recorded());
    expect([flipped(), lockedIn(), line()]).toEqual([false, ["Phone 1"], "0:17 after GO"]);
    await pass(2_490);
    expect(lockedIn()).toEqual(["Phone 1"]);
    await pass(20);
    expect([flipped(), lockedIn()]).toEqual([false, ["Phone 1", "Laptop"]]);
    await pass(1_480);
    expect(flipped()).toBe(false);
    await pass(20);
    expect([flipped(), line()]).toEqual([true, "₦2,600 apart, 26.5%"]);
    expect(document.querySelector(".replay .lowest")!.textContent).toContain("Phone 1");

    await pass(8_000);
    for (let loop = 0; loop < 3; loop++) {
      expect([flipped(), lockedIn(), line()]).toEqual([false, [], "0:00 after GO"]);
      await pass(12_270);
      expect([lockedIn(), line()]).toEqual([[], "0:12 after GO"]);
      await pass(30);
      expect(lockedIn()).toEqual(["Phone 1"]);
      await pass(9_180);
      expect(flipped()).toBe(false);
      await pass(20);
      expect(flipped()).toBe(true);
      await pass(LOOP - 12_270 - 30 - 9_180 - 20);
    }
  });

  test("always says it's recorded, and when", async () => {
    show(recorded());
    for (let ms = 0; ms < LOOP; ms += 1_000) {
      expect(caption()).toContain("Recorded 3 Feb 2031");
      expect(caption()).toContain("Uber Comfort");
      await pass(1_000);
    }
  });

  test("stops with the ring's own button, and goes on from there", async () => {
    show(recorded());
    await pass(1_000);
    fireEvent.click(screen.getByRole("button", { name: "Pause the animation" }));
    await pass(60_000);
    expect([flipped(), line()]).toEqual([false, "0:18 after GO"]);
    fireEvent.click(screen.getByRole("button", { name: "Play the animation" }));
    await pass(2_900);
    expect(flipped()).toBe(false);
    await pass(200);
    expect(flipped()).toBe(true);
  });

  test("with reduced motion it shows how the round ended, and nothing moves", async () => {
    movement(false);
    show(recorded());
    const { innerHTML } = document.querySelector(".replay")!;
    expect([flipped(), lockedIn(), line()]).toEqual([true, ["Phone 1", "Laptop"], "₦2,600 apart, 26.5%"]);
    await pass(LOOP * 2);
    expect(document.querySelector(".replay")!.innerHTML).toBe(innerHTML);
  });

  test("a screen reader gets the result once, and none of the movement", () => {
    show(recorded());
    expect(document.querySelector(".replay ul")!.closest("[aria-hidden=true]")).not.toBeNull();
    expect(caption()).toContain("Phone 1 ₦9,800 and Laptop ₦12,400. ₦2,600 apart, 26.5%.");
  });

  test("the same price is said as that, with no lowest", async () => {
    const prices = recorded().prices.map(p => ({ ...p, amountMinor: 980000, lowest: false }));
    const same = { kind: "same" as const, currency: "NGN", gapMinor: 0, gapPct: 0 };
    show(recorded({ prices, verdict: same }));
    await pass(4_100);
    expect(line()).toBe("Same price on both");
    expect(document.querySelector(".replay .lowest")).toBeNull();
    cleanup();
    show(recorded({ prices: [...prices, { ...prices[0]!, name: "Phone 2" }], verdict: same }));
    await pass(4_100);
    expect(line()).toBe("Same price on all 3");
  });

  test("a gap too small for a percentage, and people who weren't compared", async () => {
    show(recorded({ verdict: { kind: "different", currency: "NGN", gapMinor: 100, gapPct: 0 }, leftOut: 1 }));
    await pass(4_100);
    expect(line()).toBe("₦1 apart");
    expect(caption()).toContain("1 more person played and wasn’t compared.");
    cleanup();
    show(recorded({ leftOut: 2 }));
    expect(caption()).toContain("2 more people played and weren’t compared.");
  });
});
