import { useRef, useState } from "react";
import { useAct } from "../lib/act";

/**
 * For a yes or no that can be changed while it's still being sent: the last press is the one that counts.
 * One is sent at a time, so the server can't get them the wrong way round.
 */
export function useAnswer(send: (yes: boolean) => Promise<unknown>) {
  const { act, busy, problem } = useAct();
  const wantedRef = useRef(false);
  const [pressed, setPressed] = useState<boolean | null>(null); // the last press, until the server has taken it

  const press = async (yes: boolean) => {
    wantedRef.current = yes;
    setPressed(yes);
    // While one is on its way `act` does nothing, and the loop already going sends this one next.
    const taken = await act(async () => {
      for (;;) {
        const sending = wantedRef.current;
        const [sent] = await Promise.allSettled([send(sending)]);
        if (wantedRef.current !== sending) continue;
        if (sent.status === "rejected") throw sent.reason;
        return sent.value;
      }
    });
    if (taken) setPressed(null);
  };

  return { press, busy, problem, sending: busy ? pressed : null, untakenNo: pressed === false };
}
