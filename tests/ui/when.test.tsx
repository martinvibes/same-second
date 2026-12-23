import { act, cleanup, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { useAct } from "../../src/lib/act";
import { useReached, useSecondsLeft } from "../../src/lib/when";

let ahead = 0;
vi.mock("../../src/lib/serverClock", () => ({ useServerNow: () => ({ now: () => Date.now() - ahead, ready: true }) }));

const START = Date.parse("2026-12-23T09:00:00Z");
beforeEach(() => {
  vi.useFakeTimers({ now: START });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  ahead = 0;
});
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

test("a moment is reached on the server's time, not the device's", async () => {
  ahead = 7 * 60_000;
  const at = START - ahead + 5_000;
  const { result } = renderHook(() => useReached(at));
  await pass(4_950);
  expect(result.current).toBe(false);
  await pass(70);
  expect(result.current).toBe(true);
});

test("a correction to the clock while waiting is followed", async () => {
  const { result } = renderHook(() => useReached(START + 10_000));
  await pass(2_000);
  ahead = -5_000;
  await pass(3_100);
  expect(result.current).toBe(true);
});

test("no moment is never reached", async () => {
  const { result } = renderHook(() => useReached(null));
  await pass(60_000);
  expect(result.current).toBe(false);
});

test("seconds count down on the second, end at 0 and stop", async () => {
  const seen: number[] = [];
  function Left() {
    const left = useSecondsLeft(START + 3_000);
    seen.push(left);
    return <p>{left}</p>;
  }
  render(<Left />);
  await pass(950);
  expect(screen.getByText("3")).toBeDefined();
  await pass(70);
  expect(screen.getByText("2")).toBeDefined();
  await pass(1_000);
  expect(screen.getByText("1")).toBeDefined();
  await pass(60_000);
  expect([...new Set(seen)]).toEqual([3, 2, 1, 0]);
  expect(seen.length).toBeLessThan(8);
});

test("a refusal, a failure and a success each leave the right sentence", async () => {
  const { result } = renderHook(() => useAct());
  await act(async () => expect(await result.current.act(async () => ({ problem: "No." }))).toBeNull());
  expect(result.current.problem).toBe("No.");
  await act(async () => expect(await result.current.act(() => Promise.reject(new Error("x")))).toBeNull());
  expect(result.current.problem).toBe("That didn’t go through. Try again.");
  await act(async () => expect(await result.current.act(async () => ({ code: "4829" }))).toEqual({ code: "4829" }));
  expect(result.current).toMatchObject({ problem: null, busy: false });
});

test("a second press while the first is under way does nothing", async () => {
  const { result } = renderHook(() => useAct());
  const call = vi.fn<() => Promise<void>>(() => new Promise(done => setTimeout(done, 500)));
  act(() => void result.current.act(call));
  act(() => void result.current.act(call));
  expect(result.current.busy).toBe(true);
  await pass(600);
  expect(call).toHaveBeenCalledTimes(1);
  expect(result.current.busy).toBe(false);
});
