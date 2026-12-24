import { useSyncExternalStore } from "react";

const query = () => window.matchMedia?.("(prefers-reduced-motion: reduce)");

/** Whether the person has asked their device for less movement, asked just before something moves. */
export const prefersStill = () => query()?.matches ?? true;

// The same, drawn again when they change it.
export const usePrefersStill = () =>
  useSyncExternalStore(
    (changed) => {
      const media = query();
      media?.addEventListener("change", changed);
      return () => media?.removeEventListener("change", changed);
    },
    prefersStill,
  );
