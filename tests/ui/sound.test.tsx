import { act, cleanup, render, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

const clock = vi.hoisted(() => ({ ready: true, ahead: 0 }));
vi.mock("../../src/lib/serverClock", () => ({
  useServerNow: () => ({ now: () => Date.now() - clock.ahead, ready: clock.ready }),
}));

const started = vi.fn<() => void>();
class FakeAudio {
  state = "running";
  currentTime = 0;
  destination = {};
  resume = vi.fn<() => Promise<void>>();
  createGain = () => ({ gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect: (to: unknown) => to });
  createOscillator = () => ({ frequency: { value: 0 }, connect: (to: unknown) => to, start: started, stop() {} });
}

beforeEach(() => {
  Object.assign(clock, { ready: true, ahead: 0 });
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame"] });
  vi.setSystemTime(1_000_000);
  vi.stubGlobal("AudioContext", FakeAudio);
  localStorage.clear();
  started.mockClear();
  vi.resetModules();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const load = () => import("../../src/lib/sound");
const pass = (ms: number) => act(() => vi.advanceTimersByTime(ms));

test("silent until someone turns it on, then remembered", async () => {
  const sound = await load();
  sound.play("go");
  expect(started).not.toHaveBeenCalled();
  const { result } = renderHook(() => sound.useSound());
  expect(result.current.on).toBe(false);
  act(() => result.current.toggle());
  expect(result.current.on).toBe(true);
  expect(started).toHaveBeenCalledTimes(1); // so they hear what they turned on
  vi.resetModules();
  expect(renderHook((await load()).useSound).result.current.on).toBe(true);
});

test("turned off again, it's silent and nothing is kept", async () => {
  localStorage.setItem("same-second:sound", "on");
  const sound = await load();
  const { result } = renderHook(() => sound.useSound());
  act(() => result.current.toggle());
  sound.play("flip");
  expect(started).not.toHaveBeenCalled();
  expect(localStorage).toHaveLength(0);
});

test("a moment sounds once as it passes, and never for one that had gone already", async () => {
  localStorage.setItem("same-second:sound", "on");
  const { useSoundAt } = await load();
  function Moment({ at }: { at: number | null }) {
    useSoundAt(at, "go");
    return null;
  }
  const { rerender } = render(<Moment at={null} />);
  rerender(<Moment at={Date.now() + 500} />);
  pass(400);
  expect(started).not.toHaveBeenCalled();
  pass(200);
  pass(5_000);
  expect(started).toHaveBeenCalledTimes(1);
  cleanup();
  render(<Moment at={Date.now() - 10_000} />);
  pass(1_000);
  expect(started).toHaveBeenCalledTimes(1);
});

test("a clock put right around the moment doesn't make it sound twice, or late", async () => {
  localStorage.setItem("same-second:sound", "on");
  const { useSoundAt } = await load();
  function Moment({ at }: { at: number }) {
    useSoundAt(at, "go");
    return null;
  }
  const at = Date.now() + 500;
  const { rerender } = render(<Moment at={at} />);
  pass(600);
  clock.ahead = 250;
  rerender(<Moment at={at} />);
  pass(2_000);
  expect(started).toHaveBeenCalledTimes(1);

  // This device is a minute slow and doesn't know it yet: GO was 30 seconds ago.
  cleanup();
  Object.assign(clock, { ready: false, ahead: 0 });
  const gone = Date.now() + 30_000;
  const late = render(<Moment at={gone} />);
  Object.assign(clock, { ready: true, ahead: -60_000 });
  late.rerender(<Moment at={gone} />);
  pass(1_000);
  expect(started).toHaveBeenCalledTimes(1);
});

test("a browser with no sound at all changes nothing", async () => {
  vi.stubGlobal("AudioContext", undefined);
  localStorage.setItem("same-second:sound", "on");
  const { play } = await load();
  expect(() => play("tick")).not.toThrow();
});
