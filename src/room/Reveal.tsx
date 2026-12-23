import type { FunctionReturnType } from "convex/server";
import { useState } from "react";
import type { api } from "../../convex/_generated/api";
import { formatPrice } from "../../shared/money";
import { useAct } from "../lib/act";
import { useServerNow } from "../lib/serverClock";
import { useReached } from "../lib/when";
import { Amount } from "./Amount";
import { Cards } from "./Cards";
import { Checked } from "./Checked";
import { FairSplit } from "./FairSplit";
import {
  asked, headline, leftOut, lockedIn, lowest, pastRound, savedMinor, shareText, waitingFor, type Result,
} from "./words";
import "./room.css";
import "./reveal.css";

export type View = NonNullable<FunctionReturnType<typeof api.rooms.view>>;
type Round = NonNullable<View["round"]>;

// From the moment the result arrives: face down until `revealAt`, then everything about it.
export function Reveal({ view, onAgain }: { view: View; onAgain: () => Promise<unknown> }) {
  const { round } = view;
  const turned = useTurned(round?.revealAt ?? null);
  if (!round?.result) return null;

  // Everything drawn below comes from `result`, and there is none until the flip.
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
            {result && (
              <Headline result={result} meId={view.meId} flippedAt={round.revealAt!} />
            )}
          </div>
          {result && <Next view={view} round={round} result={result} onAgain={onAgain} />}
        </div>
      </div>
      {result && <Below view={view} round={round} result={result} />}
    </main>
  );
}

function Headline({ result, meId, flippedAt }: { result: Result; meId: string; flippedAt: number }) {
  const [first, second] = headline(result, meId);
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

/** Whether the cards have turned. Once they have, a clock that is put back a little can't hide them again. */
function useTurned(revealAt: number | null): boolean {
  // This device's own clock may be minutes fast, so nothing turns before the server's time is known.
  const { ready } = useServerNow();
  const reached = useReached(ready ? revealAt : null);
  const [turnedAt, setTurnedAt] = useState<number | null>(null);
  if (reached && turnedAt !== revealAt) setTurnedAt(revealAt);
  return reached || (revealAt !== null && turnedAt === revealAt);
}

type Shown = { view: View; round: Round; result: Result };

const isCompared = ({ verdict }: Result) => verdict.compared.length > 0;

function Next({ view, round, result, onAgain }: Shown & { onAgain: () => Promise<unknown> }) {
  const { act, busy, problem } = useAct();
  const compared = isCompared(result);
  return (
    <>
      {!compared && (
        <ul className="reasons">
          {leftOut(result, view.meId).map(line => <li key={line}>{line}</li>)}
        </ul>
      )}
      {(view.isHost || compared) && (
        <div className="next">
          {view.isHost && (
            <button type="button" className="button" disabled={busy} onClick={() => void act(onAgain)}>
              Run it again
            </button>
          )}
          {compared && <Share text={shareText(view.target, result, round.goAt)} />}
        </div>
      )}
      {problem && <p className="said" role="alert">{problem}</p>}
      {!view.isHost && <p className="said">{waitingFor(view.players.find(p => p.isHost)?.nickname)}</p>}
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

function Below({ view, round, result }: Shown) {
  const { target, meId, history, pattern } = view;
  const compared = isCompared(result);
  const past = history.length >= 2; // so this is the third round, or later
  if (!compared && !past) return null;

  const low = lowest(result);
  const booker = result.verdict.kind === "same" || low.length > 1 ? null : low[0]?.nickname ?? null;
  const mine = result.verdict.kind === "different" && low.some(p => p.playerId === meId);
  return (
    <div className="sheet">
      {compared && <Checked target={target} result={result} meId={meId} />}
      {compared && target.kind === "ride" && (
        <FairSplit fare={low[0]!.amountMinor} currency={low[0]!.currency} players={round.statuses.length}
          booker={mine ? "you" : booker} />
      )}
      {past && (
        <section>
          <h2>Earlier rounds</h2>
          {pattern && <p>{pattern}.</p>}
          <ul className="past">
            {history.toReversed().map(line => <li key={line.number}>{pastRound(line)}</li>)}
          </ul>
        </section>
      )}
    </div>
  );
}
