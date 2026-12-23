import { useMutation } from "convex/react";
import { useState } from "react";
import { api } from "../../convex/_generated/api";
import { hotelUrl, isBookingLink } from "../../shared/links";
import { MAX_PLAYERS } from "../../shared/room";
import type { Target } from "../../shared/types";
import { Problem } from "../components/Problem";
import { useAct } from "../lib/act";
import { useHandOver } from "../lib/arrive";
import { useSound } from "../lib/sound";
import { askedFor } from "./asked";
import { Invite } from "./Invite";
import { Person } from "./Person";
import type { View } from "./Reveal";
import type { Seat } from "./seat";
import { TakeOver, useHostGone } from "./TakeOver";

export function Lobby({ view, seat }: { view: View; seat: Seat }) {
  const { players, isHost } = view;
  const hostGone = useHostGone(view);
  const [removing, setRemoving] = useState(false);
  const host = players.find((player) => player.isHost);
  const alone = players.length < 2;
  if (alone && removing) setRemoving(false); // nobody left to remove, and the next guest needs Start
  return (
    <div className="scene">
      <main className="scene-body">
        <h1 className="asked">{askedFor(view.target)}</h1>
        <Lookup target={view.target} />
        <p className="unseen">Room code {view.code}</p>
        <div className="code" aria-hidden="true">
          {[...view.code].map((digit, i) => <span key={i}>{digit}</span>)}
        </div>
        <Invite code={view.code} />
        <People view={view} seat={seat} removing={removing} />
        {isHost && <Start alone={alone} removing={removing} seat={seat} />}
        {isHost && !alone && (
          <button type="button" className="quiet under" onClick={() => setRemoving(!removing)}>
            {removing ? "Done" : "Remove someone"}
          </button>
        )}
        {!isHost && (hostGone ? <TakeOver seat={seat} /> : <p>Waiting for {host?.nickname} to start.</p>)}
        <SoundSwitch />
      </main>
    </div>
  );
}

function SoundSwitch() {
  const { on, toggle } = useSound();
  return (
    <button type="button" className="quiet under" onClick={toggle}>
      Turn sound {on ? "off" : "on"}
    </button>
  );
}

function Lookup({ target }: { target: Target }) {
  if (target.kind === "ride") return <p>Open {target.appName}, enter this route and stop at the price.</p>;
  // A link to a site we don't know says where it goes before anyone follows it.
  const where = isBookingLink(target.url) ? "" : ` on ${new URL(target.url).hostname}`;
  return (
    <a className="link" href={hotelUrl(target)} target="_blank" rel="noopener noreferrer">
      Open the hotel page{where}
    </a>
  );
}

function People({ view, seat, removing }: { view: View; seat: Seat; removing: boolean }) {
  const { players, meId } = view;
  return (
    <ul className="people">
      {players.map(({ playerId, nickname, device }) => (
        <Person key={playerId} name={nickname} note={playerId === meId ? `this ${device}` : device} ready>
          {removing && playerId !== meId && <Remove seat={seat} playerId={playerId} nickname={nickname} />}
        </Person>
      ))}
      {players.length < MAX_PLAYERS && <Person name={players.length < 2 ? "" : "Waiting for more"} ready={false} />}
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

// Off while removing, too: it moves down to where a second tap on "Remove someone" would land.
function Start({ alone, removing, seat }: { alone: boolean; removing: boolean; seat: Seat }) {
  const start = useMutation(api.rounds.start);
  const { act, busy, problem } = useAct();
  return (
    <>
      <Problem>{problem}</Problem>
      <button
        type="button"
        className="button"
        disabled={alone || removing}
        aria-busy={busy}
        onClick={() => act(() => start(seat))}
      >
        Start the countdown
      </button>
      {alone && <p className="under">Waiting for one more device.</p>}
    </>
  );
}
