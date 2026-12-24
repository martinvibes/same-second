import { useMutation } from "convex/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../../convex/_generated/api";
import { DIDNT_GO } from "../lib/act";
import { curly } from "../lib/curly";
import { ImageProblem, shrinkImage } from "../lib/image";
import { sendPicture } from "../lib/sendPicture";
import type { View } from "./Reveal";
import type { Seat } from "./seat";

type Shot = { attempt: number; url: string };
type Trouble = { why: string; attempt?: number; lost?: boolean }; // which attempt it's about, and whether no answer came
type Mine = Pick<NonNullable<NonNullable<View["round"]>["mine"]>, "attempt" | "status">;

// Sends a screenshot: shrink it, tell the server one is coming, send it.
// Another can be picked meanwhile. The older one keeps going until the server has accepted the newer, which may
// turn out not to be a picture, or come too late. So the newest one the server accepted wins.
// `mine` is what the round shows of theirs. It can know that a picture is there before the upload's answer comes, and
// also when that answer got lost.
export function useSend({ code, playerKey }: Seat, mine: Mine | null | undefined) {
  const begin = useMutation(api.capture.begin);
  const [under, setUnder] = useState<number | null>(null); // the newest one under way: its attempt, or 0 before it has one
  const [problem, setProblem] = useState<Trouble | null>(null);
  const [shot, setShot] = useState<Shot | null>(null); // to show them what they sent
  const [arrived, setArrived] = useState(0); // the attempt whose picture the server has, which it can say before the round does
  const isThere = (attempt?: number) =>
    !!attempt && !!mine && (mine.attempt > attempt || (mine.attempt === attempt && mine.status !== "sending"));
  const retake = mine?.status === "retake" ? mine.attempt : null;
  const [seen, setSeen] = useState(retake);
  if (seen !== retake) {
    setSeen(retake);
    // That's newer than anything said before it, apart from the server's own reason for this very attempt.
    if (retake !== null && problem?.attempt !== retake) setProblem(null);
  }
  const picked = useRef(0);
  const live = useRef(new Map<number, number>()); // the picks still under way, by number (a higher one is newer), and their attempts
  const lastBegin = useRef<Promise<unknown>>(Promise.resolve());
  const upload = useRef<AbortController>(null);

  useEffect(() => {
    const picks = live.current;
    return () => {
      picks.clear();
      upload.current?.abort();
    };
  }, []);
  useEffect(() => () => {
    if (shot) URL.revokeObjectURL(shot.url);
  }, [shot]);

  const send = useCallback(async (file: File) => {
    const picks = live.current;
    const pick = ++picked.current;
    const note = (attempt: number) => {
      picks.set(pick, attempt);
      setUnder([...picks.values()].at(-1)!);
    };
    note(0);
    setProblem(null);
    const end = (why: string | null, attempt?: number, lost?: boolean) => {
      if (!picks.delete(pick)) return; // replaced, or the round is gone
      setUnder([...picks.values()].at(-1) ?? null);
      // While a newer one is under way, how the older one ended is no news.
      if (why && [...picks.keys()].every(other => other < pick)) setProblem({ why: curly(why), attempt, lost });
    };

    let accepted: number | undefined;
    try {
      const picture = await shrinkImage(file);
      const bytes = await picture.arrayBuffer();
      // One at a time, so that an older one can't begin after a newer one was accepted.
      const begins = lastBegin.current.then(() => (picks.has(pick) ? begin({ code, playerKey }) : null));
      lastBegin.current = begins.catch(() => {});
      const begun = await begins;
      if (!begun || !picks.has(pick)) return;
      if ("problem" in begun) return end(begun.problem);

      // Accepted: the server has let go of any older one.
      for (const other of picks.keys()) if (other < pick) picks.delete(other);
      upload.current?.abort();
      upload.current = new AbortController();
      const { entryId, attempt } = begun;
      accepted = attempt;
      note(attempt);
      setShot({ attempt, url: URL.createObjectURL(picture) });

      const answer = await sendPicture(api.capture.send, { entryId, attempt, playerKey, bytes }, upload.current);
      if (!picks.has(pick)) return;
      if ("problem" in answer) return end(answer.problem, attempt);
      setArrived(attempt);
      end(null);
    } catch (error) {
      end(error instanceof ImageProblem ? error.message : DIDNT_GO, accepted, true);
    }
  }, [begin, code, playerKey]);

  const sending = under !== null ? !isThere(under) : mine?.status === "sending" && mine.attempt === arrived;
  const old = problem?.lost && isThere(problem.attempt);
  return { send, sending, problem: old ? null : problem?.why ?? null, shot };
}
