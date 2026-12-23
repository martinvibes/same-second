import { MODEL_COMPANY } from "../../shared/readerModel";
import { Problem } from "../components/Problem";
import { deviceKind } from "../lib/identity";
import { usePassed, useSecondsLeft } from "../lib/when";
import { Dial, litPhones } from "../ring/Dial";
import { Person } from "./Person";
import type { View } from "./Reveal";

export type Round = NonNullable<View["round"]>;

const GO_SHOWN_MS = 3_000;
const DOING = { waiting: "waiting", sending: "sending", sent: "sent", locked: "locked in", out: "out of time" };

type Props = {
  round: Round;
  players: View["players"];
  sending: boolean;
  problem: string | null;
  onChoose: () => void;
  onType: () => void;
};

// GO, and the 90 seconds after it.
export function Capture({ round, players, sending, problem, onChoose, onType }: Props) {
  const { goAt, captureEndsAt, statuses, mine } = round;
  // A clock put back just after GO would otherwise say 91.
  const left = Math.min((captureEndsAt - goAt) / 1000, useSecondsLeft(captureEndsAt));
  const counting = usePassed(goAt + GO_SHOWN_MS);
  const seconds = left === 1 ? "second left" : "seconds left";
  const refused = mine?.status === "retake" && !sending ? "That doesn’t look like a price screen. Send another." : null;

  return (
    <div className="scene now">
      <main className="scene-body">
        <div className="dial">
          <Dial lit={litPhones(left * 1000, captureEndsAt - goAt)} />
          <h1>
            <span className="big">{counting ? left : "GO"}</span>
            <span className="left">{counting ? seconds : `${left} ${seconds}`}</span>
          </h1>
        </div>
        <div className="send">
          <Problem>{problem ?? refused}</Problem>
          {/* Still works while one is on its way: another picture replaces it. */}
          <button type="button" className="button wide" aria-busy={sending} onClick={onChoose}>
            {sending ? "Sending your screenshot" : "Choose your screenshot"}
          </button>
          <p>
            {deviceKind() === "laptop"
              ? "Take a screenshot of the price, then choose it, paste it or drop it here."
              : "Take a screenshot of the price, then send it here."}{" "}
            {MODEL_COMPANY}’s AI, through Convex, copies the price from it. We delete it an hour after the round.{" "}
            {/* A new tab, so the round stays where it is. */}
            <a href="/privacy" target="_blank">
              Privacy<span className="unseen"> (opens in a new tab)</span>
            </a>
          </p>
          <button type="button" className="quiet" onClick={onType}>
            Type the price instead
          </button>
        </div>
        <ul className="people">
          {statuses.map(({ playerId, status }) => (
            <Person
              key={playerId}
              name={players.find((player) => player.playerId === playerId)?.nickname ?? ""}
              note={DOING[status]}
              ready={status === "sent" || status === "locked"}
            />
          ))}
        </ul>
      </main>
    </div>
  );
}
