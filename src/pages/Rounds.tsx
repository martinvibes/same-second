import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { Link } from "wouter";
import { api } from "../../convex/_generated/api";
import { percent, PublicLine } from "../components/PublicLine";
import { Top } from "../components/Top";
import { Unconnected } from "../components/Unconnected";
import { useTitle } from "../lib/arrive";
import { convex } from "../lib/convex";
import "./rounds.css";

export function Rounds() {
  useTitle("Public rounds");
  return convex ? <Public /> : <Unconnected />;
}

function Public() {
  const stats = useQuery(api.publish.stats);
  const latest = useQuery(api.publish.latest);
  const none = stats?.rounds === 0;

  return (
    <>
      <Top />
      <main className="page rounds">
        <h1>{none ? "No public rounds yet" : "Public rounds"}</h1>
        {none && <Link href="/new" className="button">Start a round</Link>}
        {stats && !none && <Totals {...stats} />}
        {latest && latest.length > 0 && (
          <>
            <h2>Latest rounds</h2>
            <ul className="latest">
              {latest.map((round, i) => <li key={i}><PublicLine round={round} /></li>)}
            </ul>
          </>
        )}
        <h2>What isn’t counted</h2>
        <ul>
          <li>Rounds on our sample hotels.</li>
          <li>Rounds where a price we compared was typed, or relied on something its screenshot didn’t show.</li>
          <li>Rounds where some screens said whether tax was in the price and others didn’t.</li>
          <li>
            Rounds where someone we compared said no, didn’t answer before the next round, or was removed from the room
            first.
          </li>
          <li>Rounds past our daily limit, which stops anyone filling this page.</li>
        </ul>
        <p>People choose which rounds to show, so this isn’t a fair sample of all prices.</p>
      </main>
    </>
  );
}

function Totals({ rounds, withGap, middleGapPct }: FunctionReturnType<typeof api.publish.stats>) {
  return (
    <dl className="totals">
      <div>
        <dt>{rounds === 1 ? "round, with" : "rounds, each with"} a yes from everyone compared</dt>
        <dd>{rounds}</dd>
      </div>
      <div>
        <dt>of them had different prices</dt>
        <dd>{withGap}</dd>
      </div>
      <div>
        <dt>is the middle gap, with equal prices as 0%</dt>
        <dd>{percent(middleGapPct ?? 0)}</dd>
      </div>
    </dl>
  );
}
