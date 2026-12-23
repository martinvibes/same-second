// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createServerClock, estimateOffset, type ServerClock } from "../../src/lib/serverClock";

const SERVER = Date.UTC(2026, 11, 28, 7, 14, 50);
const MINUTE = 60_000;

// The server's time and the steady clock move with the fake timers. The device's wall clock is wrong by `skew`,
// and the steady one has missed `asleep`.
let skew: number;
let asleep: number;
let clocks: ServerClock[];
const serverNow = () => Date.now();
const local = { wall: () => Date.now() + skew, steady: () => Date.now() - SERVER - asleep };
// Time passes for everyone but the steady clock, and no timer runs.
const sleep = (ms: number) => {
  vi.setSystemTime(Date.now() + ms);
  asleep += ms;
};
const wait = (ms: number) => new Promise<void>(done => setTimeout(done, ms));
const tick = (ms: number) => vi.advanceTimersByTimeAsync(ms);

// A server `up` ms away and `down` ms back.
const server = (trips: () => [up: number, down: number] = () => [10, 10]) =>
  vi.fn<() => Promise<number>>(async () => {
    const [up, down] = trips();
    await wait(up);
    const stamp = serverNow();
    await wait(down);
    return stamp;
  });
function start(ask: () => Promise<number>, link?: ReturnType<typeof socket>) {
  const clock = createServerClock(ask, local, link);
  clocks.push(clock);
  return clock;
}
// Stands in for the socket to the backend. `set` reports every change of state, as Convex does.
function socket(up: boolean) {
  const told = new Set<() => void>();
  return {
    connected: () => up,
    subscribe: (changed: () => void) => {
      told.add(changed);
      return () => void told.delete(changed);
    },
    set: (now: boolean) => {
      up = now;
      told.forEach(changed => changed());
    },
    listening: () => told.size,
  };
}
const wake = () => {
  hide("visible");
  window.dispatchEvent(new Event("online"));
};
const hide = (state: "hidden" | "visible") => {
  vi.spyOn(document, "visibilityState", "get").mockReturnValue(state);
  document.dispatchEvent(new Event("visibilitychange"));
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(SERVER);
  skew = 0;
  asleep = 0;
  clocks = [];
});
afterEach(() => {
  cleanup();
  clocks.forEach(clock => clock.stop());
  vi.useRealTimers();
  vi.restoreAllMocks();
});

test("the offset comes from the shortest round trip, stamped in its middle", () => {
  expect(estimateOffset([
    { sentAt: 0, serverAt: 9_000, receivedAt: 900 },
    { sentAt: 1_000, serverAt: 6_020, receivedAt: 1_040 },
    { sentAt: 2_000, serverAt: 99, receivedAt: 2_300 },
  ])).toBe(5_000);
  expect(estimateOffset([])).toBe(0);
});

test("asks five times, one after another, and believes the quickest", async () => {
  // Lopsided trips give wrong answers; only the third is quick and even.
  const trips: [number, number][] = [[900, 100], [100, 700], [5, 5], [600, 0], [0, 400]];
  let call = 0;
  const ask = server(() => trips[call++]!);
  const clock = start(ask);
  expect(ask).toHaveBeenCalledTimes(1);
  await tick(3_000);
  expect(ask).toHaveBeenCalledTimes(5);
  await tick(3_000); // lets any spread correction finish
  expect(clock.now()).toBe(serverNow());
});

test("a device 7 minutes fast still gets the server's time", async () => {
  skew = 7 * MINUTE;
  const clock = start(server());
  expect(clock.ready).toBe(false);
  expect(clock.now()).toBe(serverNow() + 7 * MINUTE);
  await tick(20);
  expect(clock.ready).toBe(true);
  expect(clock.now()).toBe(serverNow());
});

test("changing the device clock mid-round changes nothing", async () => {
  const clock = start(server());
  await tick(1_000);
  skew = -3 * 60 * MINUTE;
  expect(clock.now()).toBe(serverNow());
  await tick(2 * MINUTE);
  expect(clock.now()).toBe(serverNow());
});

// The server's clock is stepped, so the next round finds the page `by` ms out.
async function correct(by: number) {
  let drift = 0;
  const clock = start(async () => {
    await wait(10);
    const stamp = serverNow() + drift;
    await wait(10);
    return stamp;
  });
  await tick(100);
  await tick(MINUTE - 200);
  drift = by;
  let last = clock.now();
  const seen: number[] = []; // how far each 10 ms step moved
  for (let i = 0; i < 400; i++) {
    await tick(10);
    seen.push(clock.now() - last);
    last = clock.now();
  }
  expect(clock.now()).toBeCloseTo(serverNow() + by, 6);
  return seen;
}

test("a small backward correction is spread over 2 s and never runs time backwards", async () => {
  const steps = await correct(-200);
  expect(Math.min(...steps)).toBeGreaterThan(8);
  expect(steps.filter(step => step < 9.5).length).toBeGreaterThanOrEqual(199);
  expect(steps.filter(step => step < 9.5).length).toBeLessThanOrEqual(201);
});

test("a small forward correction is spread too", async () => {
  const steps = await correct(200);
  expect(Math.max(...steps)).toBeCloseTo(11, 6);
});

test("a large correction applies at once", async () => {
  const steps = await correct(-5_000);
  expect(steps.filter(step => Math.abs(step - 10) > 1)).toEqual([expect.closeTo(-4_990, 6)]);
});

test("samples again every 60 s, when the page is seen again and when back online", async () => {
  const ask = server();
  start(ask);
  await tick(1_000);
  expect(ask).toHaveBeenCalledTimes(5);
  await tick(MINUTE);
  expect(ask).toHaveBeenCalledTimes(10);
  hide("hidden");
  await tick(1_000);
  expect(ask).toHaveBeenCalledTimes(10);
  hide("visible");
  await tick(1_000);
  expect(ask).toHaveBeenCalledTimes(15);
  window.dispatchEvent(new Event("online"));
  await tick(1_000);
  expect(ask).toHaveBeenCalledTimes(20);
});

// Answers `count` times and then never again, like a socket that has died without saying so.
const thenSilent = (count: number) => {
  const good = server();
  let calls = 0;
  return vi.fn<() => Promise<number>>(() => (++calls > count ? new Promise<number>(() => {}) : good()));
};
const error = (clock: ServerClock) => Math.abs(clock.now() - serverNow());

test("right after waking the time is right, before anything has been asked", async () => {
  skew = 7 * MINUTE;
  const clock = start(server());
  await tick(1_000);
  sleep(10 * MINUTE);
  expect(error(clock)).toBeLessThan(50);
  wake();
  expect(error(clock)).toBeLessThan(50);
});

test("and stays right when no answer ever comes", async () => {
  const clock = start(thenSilent(5));
  await tick(1_000);
  sleep(10 * MINUTE);
  wake();
  expect(error(clock)).toBeLessThan(50);
  await tick(2 * MINUTE);
  expect(error(clock)).toBeLessThan(50);
});

test("a wake-up with no event is noticed within a few seconds", async () => {
  const ask = server();
  const clock = start(ask);
  await tick(1_000);
  sleep(10 * MINUTE);
  expect(error(clock)).toBeLessThan(50);
  expect(ask).toHaveBeenCalledTimes(5);
  await tick(3_000);
  expect(ask.mock.calls.length).toBeGreaterThan(5);
  await tick(1_000);
  expect(error(clock)).toBeLessThan(50);
});

test("a sleep in the middle of a round mixes no old samples in", async () => {
  // The two before the sleep are the quickest, so they would win if they were kept.
  let calls = 0;
  const clock = start(server(() => (++calls <= 2 ? [1, 1] : [10, 10])));
  await tick(10);
  sleep(10 * MINUTE);
  await tick(5_000);
  expect(error(clock)).toBeLessThan(50);
});

test("a sleep before the first answer doesn't spoil it", async () => {
  // Stamped before the sleep, received after: it looks quick and is ten minutes old.
  let calls = 0;
  const clock = start(server(() => (++calls === 1 ? [1, 30] : [40, 40])));
  await tick(10);
  sleep(10 * MINUTE);
  await tick(5_000);
  expect(error(clock)).toBeLessThan(50);
});

test("a sleep as a round gives up doesn't erase the gap", async () => {
  // One answer, then nine refusals: the round ends a second after the last one.
  const good = server();
  let calls = 0;
  const clock = start(() => (++calls > 1 && calls <= 10 ? Promise.reject(new Error("refused")) : good()));
  await tick(9_005);
  expect(calls).toBe(10);
  sleep(10 * MINUTE);
  await tick(100);
  expect(error(clock)).toBeLessThan(50);
});

test("a wall clock put forward by hand is corrected by the first answer", async () => {
  const clock = start(thenSilent(6));
  await tick(1_000);
  skew = 5 * MINUTE;
  // It can't be told from a sleep until the server answers.
  expect(error(clock)).toBeCloseTo(5 * MINUTE, -2);
  await tick(3_100);
  expect(error(clock)).toBeLessThan(50);
});

test("a jump in the middle of a round is put right by the next answers, not at the round's end", async () => {
  const clock = start(server());
  await tick(30);
  skew = 5 * MINUTE;
  await tick(40); // the round would have run to 100
  expect(error(clock)).toBeLessThan(50);
});

test("a wall clock put back moves nothing, and a later sleep is still seen", async () => {
  const clock = start(thenSilent(5));
  await tick(1_000);
  skew = -5 * MINUTE;
  for (let last = clock.now(), i = 0; i < 100; i++) {
    await tick(100);
    expect(clock.now()).toBe(last + 100);
    last = clock.now();
  }
  sleep(2 * MINUTE);
  expect(error(clock)).toBeLessThan(50);
});

test("a failed ask is tried again, and nothing throws", async () => {
  skew = 7 * MINUTE;
  const good = server();
  let calls = 0;
  const clock = start(() => {
    calls++;
    if (calls === 1) throw new Error("thrown at once");
    if (calls === 2) return Promise.reject(new Error("refused"));
    return good();
  });
  await tick(100);
  expect(clock.ready).toBe(false);
  await tick(3_000);
  expect(clock.ready).toBe(true);
  expect(clock.now()).toBe(serverNow());
});

test("an answer slower than 5 s is dropped, and asked again once it's out of the queue", async () => {
  skew = 7 * MINUTE;
  let calls = 0;
  const ask = server(() => (++calls === 1 ? [20_000, 0] : [10, 10]));
  const clock = start(ask);
  await tick(19_000);
  expect(ask).toHaveBeenCalledTimes(1);
  expect(clock.ready).toBe(false);
  await tick(2_000); // the late answer arrives, and is ignored
  expect(ask.mock.calls.length).toBeGreaterThan(1);
  expect(clock.ready).toBe(true);
  await tick(3_000);
  expect(clock.now()).toBe(serverNow());
});

test("never more than one unanswered ask, whatever happens meanwhile", async () => {
  // The socket has died but nobody has noticed yet.
  let answer!: (time: number) => void;
  const good = server();
  const ask = vi.fn<() => Promise<number>>(good).mockImplementationOnce(() => new Promise(done => { answer = done; }));
  const link = socket(true);
  const clock = start(ask, link);
  await tick(MINUTE);
  wake();
  link.set(false);
  await tick(MINUTE);
  link.set(true);
  await tick(8 * MINUTE);
  expect(ask).toHaveBeenCalledTimes(1);
  answer(serverNow() - 10 * MINUTE); // far too old to believe
  await tick(1_000);
  expect(ask).toHaveBeenCalledTimes(6);
  expect(clock.now()).toBe(serverNow());
});

test("asks nothing while disconnected, and starts a round on connecting", async () => {
  skew = 7 * MINUTE;
  const ask = server();
  const link = socket(false);
  const clock = start(ask, link);
  await tick(5 * MINUTE);
  wake();
  await tick(5 * MINUTE);
  expect(ask).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(1); // the check for sleep
  link.set(true);
  expect(ask).toHaveBeenCalledTimes(1);
  await tick(1_000);
  expect(ask).toHaveBeenCalledTimes(5);
  expect(clock.now()).toBe(serverNow());
});

test("a dropped connection stops the asking until it's back", async () => {
  const ask = server();
  const link = socket(true);
  const clock = start(ask, link);
  await tick(50); // part way through the first round
  const before = ask.mock.calls.length;
  link.set(false);
  await tick(10 * MINUTE);
  expect(ask.mock.calls.length).toBe(before);
  expect(clock.ready).toBe(true);
  link.set(true);
  expect(ask.mock.calls.length).toBe(before + 1);
  await tick(1_000);
  expect(ask.mock.calls.length).toBe(before + 5);
});

test("other news about a live connection doesn't restart the round", async () => {
  const ask = server();
  const link = socket(true);
  start(ask, link);
  await tick(1_000);
  link.set(true);
  await tick(1_000);
  expect(ask).toHaveBeenCalledTimes(5);
});

test("stop() lets go of the connection", () => {
  const link = socket(true);
  const clock = start(server(), link);
  expect(link.listening()).toBe(1);
  clock.stop();
  expect(link.listening()).toBe(0);
});

test("with a server that keeps refusing, it keeps trying at an easy pace", async () => {
  const ask = vi.fn<() => Promise<number>>(() => Promise.reject(new Error("refused")));
  const clock = start(ask);
  await tick(MINUTE);
  expect(clock.ready).toBe(false);
  expect(ask.mock.calls.length).toBeGreaterThan(10);
  expect(ask.mock.calls.length).toBeLessThanOrEqual(61);
});

test("stop() ends the asking and every timer", async () => {
  const ask = server();
  const clock = start(ask);
  clock.stop();
  wake();
  await tick(5 * MINUTE);
  expect(ask).toHaveBeenCalledTimes(1);
  expect(vi.getTimerCount()).toBe(0);
});

// The hook, over a stand-in for the Convex client.
async function hooked() {
  vi.resetModules();
  const mutation = server();
  const link = socket(false);
  const convex = {
    mutation,
    connectionState: () => ({ isWebSocketConnected: link.connected() }),
    subscribeToConnectionState: link.subscribe,
  };
  vi.doMock("../../src/lib/convex", () => ({ convex }));
  const { useServerNow } = await import("../../src/lib/serverClock");
  return { useServerNow, mutation, link };
}

test("one clock for the whole page, a `now` that stays the same, and `ready` after the first sample", async () => {
  const { useServerNow, mutation, link } = await hooked();
  const first = renderHook(() => useServerNow());
  const second = renderHook(() => useServerNow());
  const { now } = first.result.current;
  expect(second.result.current.now).toBe(now);
  expect(first.result.current.ready).toBe(false);
  expect(mutation).not.toHaveBeenCalled(); // not before the socket is up
  link.set(true);
  expect(mutation).toHaveBeenCalledTimes(1);
  await act(() => tick(20));
  expect(first.result.current.ready).toBe(true);
  expect(second.result.current.ready).toBe(true);
  first.rerender();
  expect(first.result.current.now).toBe(now);
  await act(() => tick(1_000));
  expect(mutation).toHaveBeenCalledTimes(5);
  expect(now()).toBe(Date.now());
  // The default steady clock doesn't follow the device's.
  const server = Date.now();
  vi.setSystemTime(server - 60 * MINUTE);
  expect(now()).toBe(server);
});

test("with no backend there's no clock to run: device time, never ready, no timers", async () => {
  vi.resetModules();
  vi.doMock("../../src/lib/convex", () => ({ convex: null }));
  const { useServerNow } = await import("../../src/lib/serverClock");
  const listened = vi.spyOn(window, "addEventListener");
  const { result, rerender } = renderHook(() => useServerNow());
  const { now } = result.current;
  expect(listened.mock.calls.filter(([event]) => event === "online")).toEqual([]);
  await act(() => tick(10 * MINUTE));
  rerender();
  expect(result.current.ready).toBe(false);
  expect(result.current.now).toBe(now);
  expect(now()).toBe(Date.now());
  expect(vi.getTimerCount()).toBe(0);
});
