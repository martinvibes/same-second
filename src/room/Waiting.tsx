import type { ReactNode } from "react";
import { useSecondsLeft } from "../lib/when";
import { askedFor } from "./asked";
import type { Round } from "./Capture";
import { Lookup } from "./Lookup";
import type { View } from "./Reveal";
import type { Seat } from "./seat";
import { TakeOver } from "./TakeOver";
import { capital } from "./words";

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

/** The names of everyone else whose status is one of `open`. */
function others({ round, players, meId }: Props, open: Status[]): string[] {
  const them = round.statuses.filter(({ playerId, status }) => playerId !== meId && open.includes(status));
  return them.flatMap(({ playerId }) => players.find((player) => player.playerId === playerId)?.nickname ?? []);
}

/** `news`, then "Waiting for Tobi and Ada." if anyone else's status is one of `open`. */
function andWaiting(news: string, room: Props, open: Status[]): string {
  const who = others(room, open);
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
  return <Still round={room.round} down={["locked"]} title={title} under={<HowLong {...room} />} />;
}

/** How long those who haven't sent anything still have. After that nobody can say how long it takes. */
function HowLong(room: Props) {
  const seconds = useSecondsLeft(room.round.captureEndsAt);
  const can = others(room, ["waiting", "sending"]);
  const everyone = can.length > 1 && others(room, ["sent"]).length === 0;
  const who = everyone ? "They" : capital(names.format(can));
  const have = can.length === 1 ? "has" : "have";
  return (
    <p className="how-long">
      {can.length > 0 && seconds > 0 && `${who} ${have} ${seconds} ${seconds === 1 ? "second" : "seconds"} left.`}
    </p>
  );
}

// The server says why within moments of the end. Until then, the same answer worked out here.
function whyOut(mine: Mine | null): keyof typeof OUT {
  if (mine?.why) return mine.why;
  if (mine?.status === "sending") return "late";
  return mine?.status === "retake" ? "unreadable" : "missing";
}

/** For someone who came after the round had started, during it and after it. */
export function Watching({ view, seat, hostGone }: { view: View; seat: Seat; hostGone: boolean }) {
  const { round, players, target } = view;
  if (round!.state === "running") {
    return <Still round={round!} down={["locked"]} title="This round started before you joined. You’re in the next one." />;
  }
  const host = players.find((player) => player.isHost)?.nickname;
  return (
    <div className="scene hold">
      <main className="scene-body">
        <h1 className="verdict">
          You’re in the next round.
          {!hostGone && <span className="left"> Waiting for {host} to start it.</span>}
        </h1>
        <div className="next-up">
          <p className="asked">{askedFor(target)}</p>
          <Lookup target={target} />
        </div>
        {hostGone && <TakeOver seat={seat} host={host} to="start the round" />}
      </main>
    </div>
  );
}

type StillProps = { round: Round; down: Status[]; title: string; under?: ReactNode; children?: ReactNode };

// One card for each person, face down once theirs is in. They say what the sentence says.
function Still({ round, down, title, under, children }: StillProps) {
  const { statuses } = round;
  const size = statuses.length === 2 ? "two" : statuses.length > 4 ? "many" : "";
  return (
    <div className="scene hold">
      <main className="scene-body">
        <h1 className="asked">{title}</h1>
        {under}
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
