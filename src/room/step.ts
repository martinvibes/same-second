// The one place that decides which screen someone in a room sees.
import { HARD_STOP_MS, UPLOAD_GRACE_MS } from "../../shared/times";
import type { View } from "./Reveal";

type Round = NonNullable<View["round"]>;
type Known = Pick<Round, "state" | "playing" | "goAt" | "captureEndsAt"> & {
  mine: Pick<NonNullable<Round["mine"]>, "status" | "confirmBy"> | null;
};

export type Step = "lobby" | "countdown" | "capture" | "reading" | "check" | "waiting" | "watching" | "reveal";

/** `now` is the server's time. `sendingHere`: this tab has a picture on its way. */
export function stepOf(round: Known | null, now: number, sendingHere = false, isHost = false): Step {
  if (!round) return "lobby";
  const over = round.state === "revealed";
  // Whoever came after it had started waits for the next one, or starts it if they've taken over.
  if (!round.playing) return over && isHost ? "lobby" : "watching";
  if (over) return "reveal";
  if (now < round.goAt) return "countdown";
  const status = round.mine?.status;
  if (status === "locked" || status === "out") return "waiting";
  if (status === "check" || status === "reading") return status;
  if (status === "sending" && sendingHere) return "reading";
  return now < round.captureEndsAt ? "capture" : "waiting";
}

/**
 * Until when a price can be typed. While a picture is being read that can still change: the reading brings its own
 * limit. Once the 90 seconds are over (`over`) it's never later than when the server puts everything out. In the last
 * 20 seconds before that, which is when it's shown, no reading can move it any more.
 */
export function typeBy({ mine, captureEndsAt }: Known, sendingHere: boolean, over: boolean): number | null {
  if (mine?.status === "check") return mine.confirmBy;
  if (mine?.status === "reading") return over ? captureEndsAt + HARD_STOP_MS : null;
  return mine?.status === "sending" && sendingHere ? captureEndsAt + UPLOAD_GRACE_MS : captureEndsAt;
}
