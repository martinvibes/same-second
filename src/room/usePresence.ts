import { useMutation } from "convex/react";
import { useEffect, useState } from "react";
import { api } from "../../convex/_generated/api";
import { HEARTBEAT_MS } from "../../shared/times";
import { convex } from "../lib/convex";
import type { Seat } from "./seat";

// Tells the room that this page is open, and says goodbye when it closes. While someone is away in the
// ride app their phone stops this page, and it speaks up as soon as they're back.
export function usePresence({ code, playerKey }: Seat) {
  const heartbeat = useMutation(api.presence.heartbeat);
  const [sessionId] = useState(() => Math.random().toString(36).slice(2)); // tells this person's tabs apart

  useEffect(() => {
    let sessionToken: string | undefined;
    let asking = false;

    const beat = async () => {
      // With no connection the call is held, and one is enough to hold.
      if (asking) return;
      asking = true;
      try {
        sessionToken = (await heartbeat({ code, playerKey, sessionId }))?.sessionToken;
      } catch {
        // The next one tries again.
      } finally {
        asking = false;
      }
    };
    const seen = () => {
      if (document.visibilityState === "visible") void beat();
    };
    // A page that's closing can't wait for an answer, which is what a beacon is for.
    const leave = () => {
      if (!sessionToken) return;
      const body = JSON.stringify({ path: "presence:disconnect", args: { sessionToken }, format: "json" });
      navigator.sendBeacon(`${convex?.url}/api/mutation`, new Blob([body], { type: "application/json" }));
    };

    void beat();
    const timer = setInterval(beat, HEARTBEAT_MS);
    document.addEventListener("visibilitychange", seen);
    window.addEventListener("pagehide", leave);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", seen);
      window.removeEventListener("pagehide", leave);
      leave();
    };
  }, [heartbeat, code, playerKey, sessionId]);
}
