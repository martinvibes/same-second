// Turns the server's time into re-renders, so every screen changes at the same moment.
import { useEffect, useState } from "react";
import { useServerNow } from "./serverClock";

const NEAR_MS = 100; // from here on it looks every frame, because timers can be late
const FAR_MS = 1_000; // the clock can be corrected, so never sleep longer than this

function useTick(next: (now: number) => number | null) {
  const { now } = useServerNow();
  const [, tick] = useState(0);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let frame = 0;
    const wait = () => {
      const at = next(now());
      if (at === null) return;
      const look = () => {
        if (now() < at) return wait();
        tick(n => n + 1);
        wait();
      };
      const left = at - now();
      if (left > NEAR_MS) timer = setTimeout(look, Math.min(left - NEAR_MS, FAR_MS));
      else frame = requestAnimationFrame(look);
    };
    wait();
    return () => {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
    };
  });
  return now();
}

/** Whether the server's time has passed `at`. Turns true in the first frame after it. */
export function useReached(at: number | null): boolean {
  const now = useTick(time => (at !== null && time < at ? at : null));
  return at !== null && now >= at;
}

/** Whole seconds until `at`, rounded up, and 0 from then on. */
export function useSecondsLeft(at: number): number {
  const secondsAt = (time: number) => Math.max(0, Math.ceil((at - time) / 1000));
  const now = useTick(time => (time < at ? at - (secondsAt(time) - 1) * 1000 : null));
  return secondsAt(now);
}

/** Whether `on` has stayed true for `ms`. By the device's own timer, so it works with no connection. */
export function useLasting(on: boolean, ms: number): boolean {
  const [lasted, setLasted] = useState(false);
  useEffect(() => {
    if (!on) return;
    const timer = setTimeout(() => setLasted(true), ms);
    return () => {
      clearTimeout(timer);
      setLasted(false);
    };
  }, [on, ms]);
  return on && lasted;
}
