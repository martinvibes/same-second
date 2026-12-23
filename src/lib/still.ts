import { useSyncExternalStore } from "react";

const query = () => window.matchMedia?.("(prefers-reduced-motion: reduce)");

// True when the person has asked their device for less movement.
export const usePrefersStill = () =>
  useSyncExternalStore(
    (changed) => {
      const media = query();
      media?.addEventListener("change", changed);
      return () => media?.removeEventListener("change", changed);
    },
    () => query()?.matches ?? true,
  );
