import { useMutation, useQuery } from "convex/react";
import { type ReactNode, type RefObject, useId, useLayoutEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { api } from "../../convex/_generated/api";
import { PublicLine } from "../components/PublicLine";
import { alsoPlayed } from "../components/Replay";
import { useAct } from "../lib/act";
import { getPlayerKey } from "../lib/identity";
import type { View } from "./Reveal";
import "./publish.css";

const and = new Intl.ListFormat("en-GB", { type: "conjunction" });

/** Whether this round may be shown outside the room. Asked only of the people whose prices were compared. */
export function Publish({ view }: { view: View }) {
  const { round, isSample, meId } = view;
  const result = round?.result;
  if (isSample || !result?.verdict.publishable || !result.verdict.compared.includes(meId)) return null;
  return <Questions key={round!.number} view={view} number={round!.number} result={result} />;
}

type Result = NonNullable<NonNullable<View["round"]>["result"]>;

function Questions({ view, number, result }: { view: View; number: number; result: Result }) {
  const { code, target, meId } = view;
  const [playerKey] = useState(getPlayerKey);
  const seat = { code, playerKey, number };
  const asked = useQuery(api.publish.question, seat);
  const publish = useMutation(api.publish.agree);
  const record = useMutation(api.recordings.agree);
  const leftFocusRef = useRef(false);
  if (!asked) return null;

  const { line, replay, isPublic, someoneRemoved } = asked;
  const leftOut = result.verdict.excluded.length + result.verdict.absent.length;
  const waitingFor = (ids: string[]) => ids.filter(id => id !== meId)
    .map(id => result.prices.find(p => p.playerId === id)?.nickname ?? "someone");
  return (
    <>
      {isPublic && (
        <Settled title="These numbers are public." leftFocusRef={leftFocusRef}>
          They’re one line on the <Link href="/rounds">public rounds page</Link>, without names.
        </Settled>
      )}
      {replay?.isRecorded && (
        <Settled title="This round is recorded." leftFocusRef={leftFocusRef}>
          Our home page can replay it, without names or places.
        </Settled>
      )}
      {someoneRemoved && !isPublic && !replay?.isRecorded && (
        <Settled title="This round stays in the room." leftFocusRef={leftFocusRef}>
          Someone we compared was removed, so it can’t be shown anywhere else.
        </Settled>
      )}
      {!someoneRemoved && !isPublic && (
        <Question title="Can we show these numbers in public?" until="public" {...asked} leftFocusRef={leftFocusRef}
          others={waitingFor(asked.waiting)} onAnswer={yes => publish({ ...seat, yes })}
          ifNo="Not everyone said yes, so this won’t go on the public rounds page.">
          <p>If everyone we ask says yes, this goes on the <Link href="/rounds">public rounds page</Link>:</p>
          <p className="would-show"><PublicLine round={line} /></p>
          <p>No names, no places and none of the prices.</p>
        </Question>
      )}
      {!someoneRemoved && replay && !replay.isRecorded && (
        <Question title="Can we replay this round on our home page?" until="recorded" {...replay} leftFocusRef={leftFocusRef}
          others={waitingFor(replay.waiting)} onAnswer={yes => record({ ...seat, yes })}
          ifNo="Not everyone said yes, so our home page won’t replay this round."
          ifYes="Everyone said yes. We can record this round now.">
          <p>
            Anyone could see every price, when it was locked in, “{target.option}” on {target.appName}, the result
            and the date.{leftOut > 0 && ` It would also say that ${alsoPlayed(leftOut)}`}
          </p>
          <p>You’d be “Phone 1” or “Laptop”. No names, no places and no pictures.</p>
        </Question>
      )}
    </>
  );
}

type Focus = { leftFocusRef: RefObject<boolean> };

/** What takes a question's place. The buttons go with the question, so whoever was on one is brought here. */
function Settled({ title, leftFocusRef, children }: Focus & { title: string; children: ReactNode }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    if (leftFocusRef.current) heading.current?.focus({ preventScroll: true });
    leftFocusRef.current = false;
  }, [leftFocusRef]);
  return (
    <section>
      <h2 ref={heading} tabIndex={-1}>{title}</h2>
      <p>{children}</p>
    </section>
  );
}

type Props = Focus & {
  title: string; until: string; mine: boolean | null; waiting: string[]; allYes: boolean; others: string[];
  ifNo: string; ifYes?: string; onAnswer: (yes: boolean) => Promise<unknown>; children: ReactNode;
};

function Question(props: Props) {
  const { title, until, mine, waiting, allYes, others, ifNo, ifYes, onAnswer, leftFocusRef, children } = props;
  const { act, busy, problem } = useAct();
  const heading = useId();
  const section = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const here = section.current;
    // This runs just before the question is taken off the page.
    return () => {
      if (here?.contains(document.activeElement)) leftFocusRef.current = true;
    };
  }, [leftFocusRef]);

  const answer = (yes: boolean, word: string) => (
    <button type="button" className="answer" aria-describedby={heading} aria-pressed={mine === yes} aria-busy={busy}
      onClick={() => void act(() => onAnswer(yes))}>
      {word}
    </button>
  );
  return (
    <section className="question" ref={section}>
      <h2 id={heading}>{title}</h2>
      {children}
      <div className="answers">
        {answer(true, "Yes")}
        {answer(false, "No")}
      </div>
      {problem && <p role="alert">{problem}</p>}
      <output>
        {others.length > 0 && `Still to answer: ${and.format(others)}. There’s no rush.`}
        {waiting.length === 0 && (allYes ? ifYes : ifNo)}
      </output>
      {mine !== null && <p>You can change your answer until the round is {until} or the next one starts.</p>}
    </section>
  );
}
