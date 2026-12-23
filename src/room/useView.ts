import { type RequestForQueries, useQueries } from "convex/react";
import { useEffect, useMemo, useState } from "react";
import { api } from "../../convex/_generated/api";
import type { View } from "./Reveal";
import type { Seat } from "./seat";

const WAITS_MS = [500, 1_000, 2_000, 4_000, 8_000];

/**
 * The room, live. Null when this person has no seat in it. If the server fails to answer, which a busy one
 * can, the last answer stays on screen and it's asked again. Only when it keeps failing does this throw.
 */
export function useView(seat: Seat): View | null | undefined {
  const [last, setLast] = useState<View | null>();
  const [failures, setFailures] = useState(0);
  const [resting, setResting] = useState(false);
  // A failure stands until the question is taken back and asked anew.
  const asked = useMemo((): RequestForQueries =>
    (resting ? {} : { view: { query: api.rooms.view, args: seat } }), [resting, seat]);
  const answer = useQueries(asked).view as View | null | undefined | Error;

  if (answer instanceof Error) {
    if (failures === WAITS_MS.length) throw answer;
    setFailures(failures + 1);
    setResting(true);
  } else if (answer !== undefined && (answer !== last || failures > 0)) {
    setLast(answer);
    setFailures(0);
  }

  useEffect(() => {
    if (!resting) return;
    const timer = setTimeout(() => setResting(false), WAITS_MS[failures - 1]);
    return () => clearTimeout(timer);
  }, [resting, failures]);

  return answer instanceof Error || answer === undefined ? last : answer;
}
