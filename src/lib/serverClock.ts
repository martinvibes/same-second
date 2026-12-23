// The server's time, so that every screen in a room counts down to the same instant.
import { useSyncExternalStore } from "react";
import { api } from "../../convex/_generated/api";
import { convex } from "./convex";

type Sample = { sentAt: number; serverAt: number; receivedAt: number };

const SAMPLES = 5;
const TRIES = 10; // per round, so a dead connection doesn't pile up asks
const SLOW_MS = 5_000;
const RETRY_MS = 1_000;
const ROUND_MS = 60_000;
const SMOOTH_UNDER_MS = 250;
const SMOOTH_MS = 2_000;

// The quickest trip leaves least room for the server's stamp to be anywhere but its middle.
export function estimateOffset(samples: Sample[]): number {
  let best: Sample | undefined;
  for (const s of samples) if (!best || s.receivedAt - s.sentAt < best.receivedAt - best.sentAt) best = s;
  return best ? best.serverAt - (best.sentAt + best.receivedAt) / 2 : 0;
}

export type ServerClock = {
  now: () => number;
  readonly ready: boolean;
  subscribe: (changed: () => void) => () => void; // told when `ready` turns true
  stop: () => void;
};

export function createServerClock(
  ask: () => Promise<number>,
  local = { wall: () => Date.now(), steady: () => performance.now() },
): ServerClock {
  const listeners = new Set<() => void>();
  let ready = false;
  let round = 0;
  let next: ReturnType<typeof setTimeout> | undefined;
  // Server time is steady() plus an offset, which slides from `from` to `to` after `at`.
  let from = 0, to = 0, at = 0;

  const offset = (time: number) => to - (to - from) * Math.max(0, 1 - (time - at) / SMOOTH_MS);

  function apply(estimate: number) {
    const time = local.steady();
    const current = offset(time);
    from = ready && Math.abs(estimate - current) < SMOOTH_UNDER_MS ? current : estimate;
    to = estimate;
    at = time;
    if (ready) return;
    ready = true;
    listeners.forEach(changed => changed());
  }

  async function sample(): Promise<Sample | null> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const sentAt = local.steady();
      const tooSlow = new Promise<never>((_, give) => { timer = setTimeout(give, SLOW_MS); });
      const serverAt = await Promise.race([ask(), tooSlow]);
      return { sentAt, serverAt, receivedAt: local.steady() };
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  // A newer round replaces this one: what it gathered may be from before the device slept.
  async function measure() {
    const mine = ++round;
    clearTimeout(next);
    const samples: Sample[] = [];
    for (let tries = 0; tries < TRIES && samples.length < SAMPLES; tries++) {
      const got = await sample();
      if (mine !== round) return;
      if (got) {
        samples.push(got);
        // The first answer of all is used straight away; later rounds wait for their best.
        if (!ready) apply(estimateOffset(samples));
      } else {
        await new Promise(done => setTimeout(done, RETRY_MS));
        if (mine !== round) return;
      }
    }
    if (samples.length) apply(estimateOffset(samples));
    next = setTimeout(measure, samples.length ? ROUND_MS : RETRY_MS);
  }

  const seen = () => { if (document.visibilityState === "visible") void measure(); };
  globalThis.document?.addEventListener("visibilitychange", seen);
  globalThis.window?.addEventListener("online", measure);
  void measure();

  return {
    now: () => {
      if (!ready) return local.wall();
      const time = local.steady();
      return time + offset(time);
    },
    get ready() {
      return ready;
    },
    subscribe: changed => {
      listeners.add(changed);
      return () => listeners.delete(changed);
    },
    stop: () => {
      round++;
      clearTimeout(next);
      globalThis.document?.removeEventListener("visibilitychange", seen);
      globalThis.window?.removeEventListener("online", measure);
    },
  };
}

// One for the whole page, started by the first component that asks.
let page: ServerClock | undefined;
const ask = () => convex ? convex.mutation(api.time.now, {}) : Promise.reject(new Error("No backend"));
const pageClock = () => (page ??= createServerClock(ask));

export function useServerNow(): { now: () => number; ready: boolean } {
  const clock = pageClock();
  const ready = useSyncExternalStore(clock.subscribe, () => clock.ready);
  return { now: clock.now, ready };
}
