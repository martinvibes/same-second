import type { ReactNode } from "react";
import type { Round } from "./Capture";
import type { View } from "./Reveal";

type Mine = NonNullable<Round["mine"]>;
type Status = Round["statuses"][number]["status"];
type Props = { round: Round; players: View["players"]; meId: View["meId"] };

const OUT = {
  missing: "Time ran out before you sent a price.",
  late: "Your screenshot arrived too late for this round.",
  unreadable: "We couldn’t read your screenshot in time.",
  unconfirmed: "Time ran out before you locked your price in.",
};

const names = new Intl.ListFormat("en-GB");

/** `news`, then "Waiting for Tobi and Ada." if anyone else's status is one of `open`. */
function andWaiting(news: string, { round, players, meId }: Props, open: Status[]): string {
  const others = round.statuses.filter(({ playerId, status }) => playerId !== meId && open.includes(status));
  const who = others.flatMap(({ playerId }) => players.find((player) => player.playerId === playerId)?.nickname ?? []);
  return who.length ? `${news} Waiting for ${names.format(who)}.` : news;
}

/** `onType` comes once the reading has taken long enough to offer another way. */
export function Reading({ onType, ...room }: Props & { onType: (() => void) | null }) {
  const title = andWaiting("Reading your screenshot.", room, ["waiting", "sending"]);
  return (
    <Still round={room.round} down={["sent", "locked"]} title={title}>
      {onType && (
        <button type="button" className="button" onClick={onType}>
          Type it instead
        </button>
      )}
    </Still>
  );
}

/** For someone who is done with this round: their price is in, or it's too late for it. */
export function Waiting(room: Props) {
  const { mine } = room.round;
  const news = mine?.status === "locked" ? "Locked in." : OUT[whyOut(mine)];
  const title = andWaiting(news, room, ["waiting", "sending", "sent"]);
  return <Still round={room.round} down={["locked"]} title={title} />;
}

// The server says why within moments of the end. Until then, the same answer worked out here.
function whyOut(mine: Mine | null): keyof typeof OUT {
  if (mine?.why) return mine.why;
  if (mine?.status === "sending") return "late";
  return mine?.status === "retake" ? "unreadable" : "missing";
}

export function Watching({ round }: Pick<Props, "round">) {
  return <Still round={round} down={["locked"]} title="This round started before you joined. You’re in the next one." />;
}

// One card for each person, face down once theirs is in. They say what the sentence says.
function Still({ round, down, title, children }: { round: Round; down: Status[]; title: string; children?: ReactNode }) {
  const { statuses } = round;
  const size = statuses.length === 2 ? "two" : statuses.length > 4 ? "many" : "";
  return (
    <div className="scene hold">
      <main className="scene-body">
        <h1 className="asked">{title}</h1>
        <ul className={`cards ${size}`} aria-hidden="true">
          {statuses.map(({ playerId, status }) => (
            <li key={playerId} className="card">
              <div className={down.includes(status) ? "side back" : "side open"} />
            </li>
          ))}
        </ul>
        {children}
      </main>
    </div>
  );
}
