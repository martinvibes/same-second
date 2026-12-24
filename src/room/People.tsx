// Who is in the room, and the host's way to remove someone, in the lobby and under a result.
import { useMutation } from "convex/react";
import { type ReactNode, type Ref, useState } from "react";
import { api } from "../../convex/_generated/api";
import { Problem } from "../components/Problem";
import { useAct } from "../lib/act";
import { useHandOver } from "../lib/arrive";
import { Person } from "./Person";
import type { View } from "./Reveal";
import type { Seat } from "./seat";

/** Whether the host is removing people. Ends by itself when nobody is left to remove. */
export function useRemoving(players: View["players"]) {
  const alone = players.length < 2;
  const [removing, setRemoving] = useState(false);
  if (alone && removing) setRemoving(false); // the next guest needs the button that starts
  const button = !alone && (
    <button type="button" className="quiet under" onClick={() => setRemoving(!removing)}>
      {removing ? "Done" : "Remove someone"}
    </button>
  );
  return { alone, removing, button };
}

type PeopleProps = { view: View; seat: Seat; removing: boolean; ref?: Ref<HTMLUListElement>; children?: ReactNode };

export function People({ view, seat, removing, ref, children }: PeopleProps) {
  const { players, meId } = view;
  return (
    <ul ref={ref} className="people" aria-label={removing ? "Remove someone" : undefined}>
      {players.map(({ playerId, nickname, device }) => (
        <Person key={playerId} name={nickname} note={playerId === meId ? `this ${device}` : device} ready>
          {removing && playerId !== meId && <Remove seat={seat} playerId={playerId} nickname={nickname} />}
        </Person>
      ))}
      {children}
    </ul>
  );
}

type RemoveProps = { seat: Seat; playerId: View["meId"]; nickname: string };

function Remove({ seat, playerId, nickname }: RemoveProps) {
  const removePlayer = useMutation(api.rooms.removePlayer);
  const { act, busy, problem } = useAct();
  const button = useHandOver();
  return (
    <>
      <button
        ref={button}
        type="button"
        className="quiet"
        aria-label={`Remove ${nickname}`}
        aria-busy={busy}
        onClick={() => act(() => removePlayer({ ...seat, playerId }))}
      >
        Remove
      </button>
      <Problem>{problem}</Problem>
    </>
  );
}
