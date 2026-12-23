// The server's time, so that every screen in a room counts down to the same instant.
import { useSyncExternalStore } from "react";
import { api } from "../../convex/_generated/api";
import { convex } from "./convex";

type Sample = { sentAt: number; serverAt: number; receivedAt: number };

const SAMPLES = 5;
const TRIES = 10; // per round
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

// Whether an ask can leave now. `subscribe` reports any change to that.
type Link = { connected: () => boolean; subscribe: (changed: () => void) => () => void };

export function createServerClock(
  ask: () => Promise<number>,
  local = { wall: () => Date.now(), steady: () => performance.now() },
  link: Link = { connected: () => true, subscribe: () => () => {} },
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

  // Settles when the ask still out there does. There is never a second one behind it.
  let unanswered: Promise<void> | null = null;

  async function sample(): Promise<Sample | null> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const sentAt = local.steady();
      const tooSlow = new Promise<never>((_, give) => { timer = setTimeout(give, SLOW_MS); });
      const answer = ask();
      const settled = () => { unanswered = null; };
      unanswered = answer.then(settled, settled);
      const serverAt = await Promise.race([answer, tooSlow]);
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
      if (unanswered) {
        await unanswered;
        if (mine !== round) return;
      }
      // Convex would hold an ask made offline and send it ahead of the person's own work.
      if (!link.connected()) return;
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

  let connected = link.connected();
  const unsubscribe = link.subscribe(() => {
    const was = connected;
    connected = link.connected();
    if (connected && !was) void measure();
  });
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
      unsubscribe();
      globalThis.document?.removeEventListener("visibilitychange", seen);
      globalThis.window?.removeEventListener("online", measure);
    },
  };
}

// With no backend there is nothing to ask, so nothing runs.
const deviceClock: ServerClock = {
  now: () => Date.now(),
  ready: false,
  subscribe: () => () => {},
  stop: () => {},
};

function connectedClock() {
  const client = convex;
  if (!client) return deviceClock;
  return createServerClock(() => client.mutation(api.time.now, {}), undefined, {
    connected: () => client.connectionState().isWebSocketConnected,
    subscribe: changed => client.subscribeToConnectionState(changed),
  });
}

// One for the whole page, started by the first component that asks.
let page: ServerClock | undefined;
const pageClock = () => (page ??= connectedClock());

export function useServerNow(): { now: () => number; ready: boolean } {
  const clock = pageClock();
  const ready = useSyncExternalStore(clock.subscribe, () => clock.ready);
  return { now: clock.now, ready };
}
