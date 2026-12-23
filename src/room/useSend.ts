import { useMutation } from "convex/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../../convex/_generated/api";
import { DIDNT_GO } from "../lib/act";
import { curly } from "../lib/curly";
import { ImageProblem, shrinkImage } from "../lib/image";
import type { Seat } from "./seat";

type Shot = { attempt: number; url: string };
type Trouble = { why: string; attempt?: number }; // which attempt it's about, if the server's answer was about one

// Sends a screenshot: shrink it, tell the server one is coming, upload it.
// Another can be picked meanwhile. The older one keeps going until the server has accepted the newer, which may
// turn out not to be a picture, or come too late. So the newest one the server accepted wins.
// `retake` is the attempt that came back as no price screen, if that's how things stand.
export function useSend({ code, playerKey }: Seat, retake: number | null) {
  const begin = useMutation(api.capture.begin);
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<Trouble | null>(null);
  const [shot, setShot] = useState<Shot | null>(null); // to show them what they sent
  const [arrived, setArrived] = useState(0); // the attempt whose picture the server has, which it can say before the round does
  const [seen, setSeen] = useState(retake);
  if (seen !== retake) {
    setSeen(retake);
    // That's newer than anything said before it, apart from the server's own reason for this very attempt.
    if (retake !== null && problem?.attempt !== retake) setProblem(null);
  }
  const picked = useRef(0);
  const live = useRef(new Set<number>()); // the picks still under way, by number: a higher one is newer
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
    picks.add(pick);
    setSending(true);
    setProblem(null);
    const end = (why: string | null, attempt?: number) => {
      if (!picks.delete(pick)) return; // replaced, or the round is gone
      setSending(picks.size > 0);
      // While a newer one is under way, how the older one ended is no news.
      if (why && [...picks].every(other => other < pick)) setProblem({ why: curly(why), attempt });
    };

    try {
      const picture = await shrinkImage(file);
      // One at a time, so that an older one can't begin after a newer one was accepted.
      const begins = lastBegin.current.then(() => (picks.has(pick) ? begin({ code, playerKey }) : null));
      lastBegin.current = begins.catch(() => {});
      const begun = await begins;
      if (!begun || !picks.has(pick)) return;
      if ("problem" in begun) return end(begun.problem);

      // Accepted: the server has let go of any older one.
      for (const other of picks) if (other < pick) picks.delete(other);
      upload.current?.abort();
      const { signal } = (upload.current = new AbortController());
      const { attempt, uploadUrl } = begun;
      setShot({ attempt, url: URL.createObjectURL(picture) });

      const headers = { "Content-Type": picture.type };
      const uploaded = await fetch(uploadUrl, { method: "POST", headers, body: picture, signal });
      const answer: { ok?: true; problem?: string } = await uploaded.json();
      if (!picks.has(pick)) return;
      if (answer.ok) setArrived(attempt);
      else if (!answer.problem) return end(DIDNT_GO);
      end(answer.problem ?? null, attempt);
    } catch (error) {
      end(error instanceof ImageProblem ? error.message : DIDNT_GO);
    }
  }, [begin, code, playerKey]);

  return { send, sending, arrived, problem: problem?.why ?? null, shot };
}
