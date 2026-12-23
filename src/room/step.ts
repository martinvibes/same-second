// The one place that decides which screen someone in a room sees.
import type { View } from "./Reveal";

type Round = NonNullable<View["round"]>;
type Known = Pick<Round, "state" | "playing" | "goAt" | "captureEndsAt"> & {
  mine: Pick<NonNullable<Round["mine"]>, "status"> | null;
};

export type Step = "lobby" | "countdown" | "capture" | "reading" | "check" | "waiting" | "watching" | "reveal";

/** `now` is the server's time. `sendingHere`: this tab has a picture on its way. */
export function stepOf(round: Known | null, now: number, sendingHere = false): Step {
  if (!round) return "lobby";
  if (round.state === "revealed") return "reveal";
  if (!round.playing) return "watching";
  if (now < round.goAt) return "countdown";
  const status = round.mine?.status;
  if (status === "locked" || status === "out") return "waiting";
  if (status === "check" || status === "reading") return status;
  if (status === "sending" && sendingHere) return "reading";
  return now < round.captureEndsAt ? "capture" : "waiting";
}
