import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { App } from "../../src/App";
import { Ring } from "../../src/ring/Ring";
import { clearServer, queries } from "./queries";
import { clock, resetServer } from "./room";

vi.mock("convex/react", async () => (await import("./queries")).convexReact);
vi.mock("../../src/lib/convex", () => ({ convex: { url: "https://test.invalid" } }));
vi.mock("../../src/lib/serverClock", async () => (await import("./room")).serverClock);
vi.mock("../../src/ring/Ring", () => ({ Ring: vi.fn<typeof Ring>(() => <canvas />) }));

const LINE = "Open this page on your phone too. Both rings turn together.";
let still = false;

beforeEach(() => {
  queries["recordings:current"] = null;
  still = false;
  vi.stubGlobal("matchMedia", () => ({ matches: still, addEventListener() {}, removeEventListener() {} }));
  window.history.pushState({}, "", "/");
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  resetServer();
  clearServer();
});

test("the ring turns on the server's time, and the same clock is passed every time so it never restarts", () => {
  clock.ahead = 7 * 60_000;
  render(<App />);
  fireEvent.click(screen.getByRole("button", { name: "Pause the animation" }));
  const clocks = vi.mocked(Ring).mock.calls.map(([{ now }]) => now);
  expect(clocks.length).toBeGreaterThan(1);
  expect(new Set(clocks).size).toBe(1);
  expect(Math.abs(clocks[0]!() - (Date.now() - clock.ahead))).toBeLessThan(1_000);
});

test("a laptop is told about the phone once both would match", () => {
  clock.ready = false;
  const { rerender } = render(<App />);
  expect(screen.queryByText(LINE)).toBeNull();
  clock.ready = true;
  rerender(<App />);
  screen.getByText(LINE);
});

test("not until it's known that there's no recorded round to show instead", () => {
  queries["recordings:current"] = undefined;
  render(<App />);
  expect(screen.queryByText(LINE)).toBeNull();
});

test("nothing is said on a phone", () => {
  const agent = vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (Linux; Android 15) Mobile");
  render(<App />);
  expect(screen.queryByText(LINE)).toBeNull();
  agent.mockRestore();
});

test("nothing is said about turning when the ring stands still", () => {
  still = true;
  render(<App />);
  expect(screen.queryByText(LINE)).toBeNull();
});
