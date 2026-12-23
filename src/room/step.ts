// The one place that decides which screen someone in a room sees.
import { UPLOAD_GRACE_MS } from "../../shared/times";
import type { View } from "./Reveal";

type Round = NonNullable<View["round"]>;
type Known = Pick<Round, "state" | "playing" | "goAt" | "captureEndsAt"> & {
  mine: Pick<NonNullable<Round["mine"]>, "status" | "confirmBy"> | null;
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

/** Until when a price can be typed. Null while a picture is being read, because the reading brings its own limit. */
export function typeBy({ mine, captureEndsAt }: Known, sendingHere: boolean): number | null {
  if (mine?.status === "check") return mine.confirmBy;
  if (mine?.status === "reading") return null;
  return mine?.status === "sending" && sendingHere ? captureEndsAt + UPLOAD_GRACE_MS : captureEndsAt;
}
