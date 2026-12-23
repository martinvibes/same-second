import { useMutation, useQuery } from "convex/react";
import { type ReactNode, useId, useState } from "react";
import { Link } from "wouter";
import { api } from "../../convex/_generated/api";
import { PublicLine } from "../components/PublicLine";
import { useAct } from "../lib/act";
import { getPlayerKey } from "../lib/identity";
import type { View } from "./Reveal";
import "./publish.css";

const and = new Intl.ListFormat("en-GB", { type: "conjunction" });

/** Whether this round may be shown outside the room. Asked only of the people whose prices were compared. */
export function Publish({ view }: { view: View }) {
  const { round, isSample, meId } = view;
  const verdict = round?.result?.verdict;
  if (isSample || !verdict?.publishable || !verdict.compared.includes(meId)) return null;
  return <Questions key={round!.number} view={view} number={round!.number} />;
}

function Questions({ view, number }: { view: View; number: number }) {
  const { code, target, round, meId } = view;
  const [playerKey] = useState(getPlayerKey);
  const seat = { code, playerKey, number };
  const asked = useQuery(api.publish.question, seat);
  const publish = useMutation(api.publish.agree);
  const record = useMutation(api.recordings.agree);
  if (!asked) return null;

  const { line, replay, isPublic } = asked;
  const waitingFor = (ids: string[]) => ids.filter(id => id !== meId)
    .map(id => round!.result!.prices.find(p => p.playerId === id)?.nickname ?? "someone");
  return (
    <>
      {isPublic ? (
        <section>
          <h2>These numbers are public.</h2>
          <p>They’re one line on the <Link href="/rounds">public rounds page</Link>, without names.</p>
        </section>
      ) : (
        <Question title="Can we show these numbers in public?" until="public" {...asked}
          others={waitingFor(asked.waiting)} onAnswer={yes => publish({ ...seat, yes })}>
          <p>If everyone we ask says yes, this goes on the <Link href="/rounds">public rounds page</Link>:</p>
          <p className="would-show"><PublicLine round={line} /></p>
          <p>No names, no places and none of the prices.</p>
        </Question>
      )}
      {replay?.isRecorded && (
        <section>
          <h2>This round is recorded.</h2>
          <p>Our home page can replay it, without names or places.</p>
        </section>
      )}
      {replay && !replay.isRecorded && (
        <Question title="Can we replay this round on our home page?" until="recorded" {...replay}
          others={waitingFor(replay.waiting)} onAnswer={yes => record({ ...seat, yes })}>
          <p>
            Anyone could see every price, when it was locked in, “{target.option}” on {target.appName}, the result
            and the date.
          </p>
          <p>You’d be “Phone 1” or “Laptop”. No names, no places and no pictures.</p>
        </Question>
      )}
    </>
  );
}

type Props = {
  title: string; until: string; mine: boolean | null; waiting: string[]; others: string[];
  onAnswer: (yes: boolean) => Promise<unknown>; children: ReactNode;
};

function Question({ title, until, mine, waiting, others, onAnswer, children }: Props) {
  const { act, busy, problem } = useAct();
  const heading = useId();
  const answer = (yes: boolean, word: string) => (
    <button type="button" className="answer" aria-describedby={heading} aria-pressed={mine === yes} aria-busy={busy}
      onClick={() => void act(() => onAnswer(yes))}>
      {word}
    </button>
  );
  return (
    <section className="question">
      <h2 id={heading}>{title}</h2>
      {children}
      <div className="answers">
        {answer(true, "Yes")}
        {answer(false, "No")}
      </div>
      {problem && <p role="alert">{problem.replaceAll("'", "’")}</p>}
      <output>
        {others.length > 0 && `Still to answer: ${and.format(others)}. There’s no rush.`}
        {waiting.length === 0 && "Not everyone said yes, so this round stays private."}
      </output>
      {mine !== null && <p>You can change your answer until the round is {until}.</p>}
    </section>
  );
}
