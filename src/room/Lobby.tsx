import { useMutation } from "convex/react";
import { api } from "../../convex/_generated/api";
import { MAX_PLAYERS } from "../../shared/room";
import { Problem } from "../components/Problem";
import { useAct } from "../lib/act";
import { useSound } from "../lib/sound";
import { askedFor } from "./asked";
import { Invite } from "./Invite";
import { Lookup } from "./Lookup";
import { People, useRemoving } from "./People";
import { Person } from "./Person";
import type { View } from "./Reveal";
import type { Seat } from "./seat";
import { TakeOver, useHostGone } from "./TakeOver";

export function Lobby({ view, seat }: { view: View; seat: Seat }) {
  const { players, isHost } = view;
  const hostGone = useHostGone(view);
  const { alone, removing, button } = useRemoving(players);
  const host = players.find((player) => player.isHost)?.nickname;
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
        <People view={view} seat={seat} removing={removing}>
          {players.length < MAX_PLAYERS && <Person name={alone ? "" : "Waiting for more"} ready={false} />}
        </People>
        {isHost && <Start alone={alone} removing={removing} seat={seat} />}
        {isHost && button}
        {!isHost && (hostGone ? <TakeOver seat={seat} host={host} to="start the round" /> : <p>Waiting for {host} to start.</p>)}
        <SoundSwitch />
      </main>
    </div>
  );
}

function SoundSwitch() {
  const { on, toggle } = useSound();
  return (
    <button type="button" className="quiet under" onClick={toggle}>
      Turn sound {on ? "off" : "on to hear GO"}
    </button>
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
