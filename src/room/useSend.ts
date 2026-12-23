import { useMutation } from "convex/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../../convex/_generated/api";
import { DIDNT_GO } from "../lib/act";
import { curly } from "../lib/curly";
import { ImageProblem, shrinkImage } from "../lib/image";
import type { Seat } from "./seat";

type Shot = { attempt: number; url: string };

// Sends a screenshot: shrink it, tell the server one is coming, upload it, tell the server it's there.
// A newer picture replaces one that's still on its way, so whatever the older one does no longer matters.
export function useSend({ code, playerKey }: Seat) {
  const begin = useMutation(api.capture.begin);
  const finish = useMutation(api.capture.finish);
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [shot, setShot] = useState<Shot | null>(null); // to show them what they sent
  const latest = useRef<AbortController>(null);

  useEffect(() => () => latest.current?.abort(), []);
  useEffect(() => () => {
    if (shot) URL.revokeObjectURL(shot.url);
  }, [shot]);

  const send = useCallback(async (file: File) => {
    latest.current?.abort();
    const { signal } = (latest.current = new AbortController());
    setSending(true);
    setProblem(null);
    const end = (why: string | null) => {
      if (signal.aborted) return;
      setSending(false);
      setProblem(why && curly(why));
    };

    try {
      const picture = await shrinkImage(file);
      if (signal.aborted) return;
      const begun = await begin({ code, playerKey });
      if (signal.aborted) return;
      if ("problem" in begun) return end(begun.problem);
      const { entryId, attempt, uploadUrl } = begun;
      setShot({ attempt, url: URL.createObjectURL(picture) });

      const headers = { "Content-Type": picture.type };
      const upload = await fetch(uploadUrl, { method: "POST", headers, body: picture, signal });
      if (!upload.ok) return end(DIDNT_GO);
      const { storageId } = await upload.json();
      if (signal.aborted) return;
      const finished = await finish({ entryId, playerKey, attempt, storageId });
      end("problem" in finished ? finished.problem : null);
    } catch (error) {
      end(error instanceof ImageProblem ? error.message : DIDNT_GO);
    }
  }, [begin, finish, code, playerKey]);

  return { send, sending, problem, shot };
}
