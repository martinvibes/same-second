import { useMutation } from "convex/react";
import { api } from "../../convex/_generated/api";
import { HOST_AWAY_MS } from "../../shared/times";
import { Problem } from "../components/Problem";
import { useAct } from "../lib/act";
import { useHandOver } from "../lib/arrive";
import { useServerNow } from "../lib/serverClock";
import { useReached } from "../lib/when";
import type { View } from "./Reveal";
import type { Seat } from "./seat";

/** Whether the server would now let this person take over from a host who's gone. */
export function useHostGone({ isHost, hostAwaySince }: View): boolean {
  const { ready } = useServerNow();
  const longEnough = useReached(hostAwaySince === null ? null : hostAwaySince + HOST_AWAY_MS);
  return ready && !isHost && longEnough;
}

type Props = { seat: Seat; host?: string; to: "start the round" | "run the next round" };

export function TakeOver({ seat, host = "The host", to }: Props) {
  const takeHost = useMutation(api.rooms.takeHost);
  const { act, busy, problem } = useAct();
  const button = useHandOver();
  return (
    <div className="take-over">
      <p>{host} seems to have left. You can {to}.</p>
      <Problem>{problem}</Problem>
      <button ref={button} type="button" className="button" aria-busy={busy} onClick={() => act(() => takeHost(seat))}>
        Take over
      </button>
    </div>
  );
}
