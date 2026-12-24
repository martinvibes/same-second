import type { FunctionReturnType } from "convex/server";
import { useState } from "react";
import type { api } from "../../convex/_generated/api";
import { formatPrice } from "../../shared/money";
import { GO_DELAY_MS } from "../../shared/times";
import { Crash } from "../components/Crash";
import { useAct } from "../lib/act";
import { prefersStill } from "../lib/still";
import { usePassed } from "../lib/when";
import { Amount } from "./Amount";
import { Cards } from "./Cards";
import { Checked } from "./Checked";
import { Publish } from "./Publish";
import { FairSplit } from "./FairSplit";
import { SAME_ON_BOTH, TryAnother, useOwnDevices, useSameOnBoth } from "./onYourOwn";
import { People, useRemoving } from "./People";
import type { Seat } from "./seat";
import { TakeOver, useHostGone } from "./TakeOver";
import {
  arrivals, asked, capital, headline, leftOut, lockedIn, lowest, pastRound, savedMinor, shareText, waitingFor, type Own, type Result,
} from "./words";
import "./room.css";
import "./reveal.css";

export type View = NonNullable<FunctionReturnType<typeof api.rooms.view>>;
type Round = NonNullable<View["round"]>;

// From the moment the result arrives: face down until `revealAt`, then everything about it.
export function Reveal({ view, seat, onAgain }: { view: View; seat: Seat; onAgain: () => Promise<unknown> }) {
  const { round } = view;
  const turned = usePassed(round?.revealAt ?? null);
  const sameOnBoth = useSameOnBoth(round?.result ?? null);
  const own = useOwnDevices(view);
  if (!round?.result) return null;

  // Everything drawn below comes from `result`, which stays null until the flip.
  const result = turned ? round.result : null;
  const count = round.result.prices.length;
  return (
    <main>
      <div className="scene hold">
        <div className="scene-body result">
          <div className="above">
            {result ? <p className="asked">{asked(view.target)}</p> : <h1 className="asked">{lockedIn(count)}</h1>}
          </div>
          <Cards count={count} result={result} />
          <div aria-live="polite">
            {result && (sameOnBoth ? <h1 className="verdict"><span>{SAME_ON_BOTH}</span></h1>
              : <Headline result={result} meId={view.meId} own={own} flippedAt={round.revealAt!} />)}
          </div>
          {result && <Next view={view} round={round} result={result} own={own} seat={seat} onAgain={onAgain} />}
        </div>
      </div>
      {result && <Below view={view} round={round} result={result} own={own} />}
    </main>
  );
}

type HeadlineProps = { result: Result; meId: string; own: Own; flippedAt: number };

function Headline({ result, meId, own, flippedAt }: HeadlineProps) {
  const [first, second] = headline(result, meId, own);
  if (!second) return <h1 className="verdict"><span>{first}</span></h1>;
  const currency = result.verdict.currency!;
  const minor = savedMinor(result, meId);
  const [before, after] = second.split(formatPrice(minor, currency));
  return (
    <h1 className="verdict">
      <span>{first} </span>
      <span>{before}<Amount minor={minor} currency={currency} flippedAt={flippedAt} />{after}</span>
    </h1>
  );
}

type Shown = { view: View; round: Round; result: Result; own: Own };

// The list opens at the bottom of the page, which is often below the screen.
const bringIn = (list: HTMLUListElement | null) =>
  list?.scrollIntoView({ block: "nearest", behavior: prefersStill() ? "auto" : "smooth" });

const isCompared = ({ verdict }: Result) => verdict.compared.length > 0;

function Next({ view, round, result, own, seat, onAgain }: Shown & { seat: Seat; onAgain: () => Promise<unknown> }) {
  const { act, busy, problem } = useAct();
  const { alone, removing, button } = useRemoving(view.players);
  const hostGone = useHostGone(view);
  const compared = isCompared(result);
  const host = view.players.find(p => p.isHost)?.nickname;
  const came = view.players.filter(p => round.statuses.every(({ playerId }) => playerId !== p.playerId));
  return (
    <>
      {!compared && (
        <ul className="reasons">
          {leftOut(result, view.meId, own).map(line => <li key={line}>{line}</li>)}
        </ul>
      )}
      {(view.isHost || compared) && (
        <div className="next">
          {view.isHost && (
            <button type="button" className="button" disabled={busy || alone} onClick={() => void act(onAgain)}>
              Run it again
            </button>
          )}
          <TryAnother kind={view.target.kind} result={result} />
          {compared && <Share text={shareText(view.target, result, round.goAt)} />}
        </div>
      )}
      {problem && <p className="said" role="alert">{problem}</p>}
      {!view.isHost && (hostGone
        ? <TakeOver seat={seat} host={host} to="run the next round" /> : <p className="said">{waitingFor(host)}</p>)}
      {view.isHost && !alone && <p className="said">It starts {GO_DELAY_MS / 1000} seconds after you press, for everyone.</p>}
      {view.isHost && alone && (
        <>
          <p className="said">Waiting for one more device.</p>
          <p className="way-in">Room code {view.code}</p>
        </>
      )}
      <output className="said">{arrivals(came.map(p => p.nickname))}</output>
      {view.isHost && button}
      {/* Under its button, so that a second tap doesn't land on someone's name. */}
      {view.isHost && removing && <People ref={bringIn} view={view} seat={seat} removing />}
    </>
  );
}

function Share({ text }: { text: string }) {
  const [said, setSaid] = useState("");

  async function share() {
    setSaid("");
    try {
      if (navigator.share) return await navigator.share({ text });
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return; // they closed it
    }
    try {
      await navigator.clipboard.writeText(text);
      setSaid("Copied.");
    } catch {
      setSaid("That didn’t copy. Try again.");
    }
  }

  return (
    <>
      <button type="button" className="button second" onClick={() => void share()}>
        Share result
      </button>
      <output className="said">{said}</output>
    </>
  );
}

function Below({ view, round, result, own }: Shown) {
  const { target, meId, history, pattern } = view;
  const compared = isCompared(result);
  const past = history.length >= 2; // so this is the third round, or later
  if (!compared && !past) return null;

  const low = lowest(result);
  const booker = result.verdict.kind === "same" || low.length > 1 ? null : low[0]?.nickname ?? null;
  const mine = result.verdict.kind === "different" && low.some(p => p.playerId === meId);
  // The server's line names people: "Mara had the lowest price in 2 of 3 rounds".
  const first = own && view.players.find(p => pattern?.startsWith(`${p.nickname} had `) && own[p.playerId]);
  const line = first ? capital(own![first.playerId]!) + pattern!.slice(first.nickname.length) : pattern;
  return (
    <div className="sheet">
      {compared && <Checked target={target} result={result} meId={meId} own={own} />}
      {compared && target.kind === "ride" && (
        <FairSplit fare={low[0]!.amountMinor} currency={low[0]!.currency} players={round.statuses.length}
          booker={mine ? "you" : booker} />
      )}
      {compared && <Crash instead={null}><Publish view={view} /></Crash>}
      {past && (
        <section>
          <h2>Earlier rounds</h2>
          {line && <p>{line}.</p>}
          <ul className="past">
            {history.toReversed().map(line => <li key={line.number}>{pastRound(line)}</li>)}
          </ul>
        </section>
      )}
    </div>
  );
}
