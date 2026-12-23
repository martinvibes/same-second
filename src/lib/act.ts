import { useCallback, useRef, useState } from "react";
import { curly } from "./curly";

export const DIDNT_GO = "That didn’t go through. Try again.";

const problemIn = (answer: unknown) =>
  typeof answer === "object" && answer !== null && "problem" in answer ? curly(String(answer.problem)) : null;

// For a button that calls the server: one call at a time, and a sentence to show if it was refused or
// never arrived. `act` gives back the answer, or null if there's a problem to show.
export function useAct() {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const running = useRef(false);

  const act = useCallback(async <T,>(call: () => Promise<T>): Promise<Exclude<T, { problem: string }> | null> => {
    if (running.current) return null;
    running.current = true;
    setBusy(true);
    setProblem(null);
    try {
      const answer = await call();
      const refused = problemIn(answer);
      if (refused === null) return answer as Exclude<T, { problem: string }>;
      setProblem(refused);
    } catch {
      setProblem(DIDNT_GO);
    } finally {
      running.current = false;
      setBusy(false);
    }
    return null;
  }, []);

  return { act, busy, problem };
}
