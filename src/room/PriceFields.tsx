// The parts shared by checking a price and typing one.
import { useEffect, useId, useRef, type ReactNode } from "react";
import { parsePrice } from "../../shared/money";
import { Problem } from "../components/Problem";
import { useSecondsLeft } from "../lib/when";
import { faulty, Field, useFault } from "./Field";

/** What on these forms a refusal is about. The server says only what's wrong, not where. */
export function placeOf(problem: string | null) {
  if (!problem) return null;
  if (/look like a price\.$|price and currency/.test(problem)) return "price";
  if (problem.startsWith("Which currency")) return "currency";
  if (problem.startsWith("Please answer every")) return "question";
  return problem.startsWith("Pick the") ? "option" : null;
}

/** Whether this is a price whose currency only the person can know, like "$9" or "9800". */
export const needsCurrency = (text: string) => parsePrice(text)?.certain === false;

type Box = {
  value: string; onChange: (text: string) => void; problem: string | null; note?: string; focused?: boolean;
};

export function PriceBox({ value, onChange, problem, note, focused = false }: Box) {
  const id = useId();
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!focused) return;
    box.current?.focus();
    box.current?.select();
  }, [focused]);
  return (
    <>
      <Field label="Price, as you see it" problem={problem} ref={box} value={value}
        onChange={event => onChange(event.target.value)} spellCheck={false} aria-describedby={note && id} />
      {note && <p className="hint" id={id}>{note}</p>}
    </>
  );
}

const COMMON = ["NGN", "USD", "GBP", "EUR", "GHS", "KES", "ZAR", "CAD", "INR"];
const NOT_MONEY = ["XDR", "XSU"]; // units banks use between themselves
const names = new Intl.DisplayNames("en", { type: "currency" });
const REST = Intl.supportedValuesOf("currency")
  // Money that's no longer used has its years in its name.
  .filter(code => !COMMON.includes(code) && !NOT_MONEY.includes(code) && !/\d/.test(names.of(code)!))
  .sort((a, b) => names.of(a)!.localeCompare(names.of(b)!, "en"));

/** Starts empty: the currency is never guessed for them. */
export function Currency({ value, onChange, problem }: Omit<Box, "note" | "focused">) {
  const id = useId();
  const wrong = useId();
  const place = useFault<HTMLDivElement>(problem);
  return (
    <>
      <div className="field" ref={place}>
        <label>
          <span>Currency</span>
          <select value={value} onChange={event => onChange(event.target.value)} {...faulty(problem, wrong, id)}>
            <option value="">Choose</option>
            {[...COMMON, ...REST].map(code => <option key={code} value={code}>{names.of(code)} ({code})</option>)}
          </select>
        </label>
        <Problem id={wrong}>{problem}</Problem>
      </div>
      {/* The others' currency is a secret until every price is locked in, so this can't say more. */}
      <p className="hint" id={id}>We can only compare prices in the same currency.</p>
    </>
  );
}

type End = {
  notice: string | null; busy: boolean; problem: string | null; confirmBy?: number | null; children?: ReactNode;
};

/** How both forms end: what to know first, the button, why it was refused if that's about no field, what else can be done, and the time left. */
export function LockIn({ notice, busy, problem, confirmBy, children }: End) {
  return (
    <>
      <p className="notice" aria-live="polite">{notice}</p>
      <button type="submit" className="button wide" disabled={busy}>Lock it in</button>
      <Problem>{problem}</Problem>
      <div className="also">{children}</div>
      {confirmBy && <TimeLeft until={confirmBy} />}
    </>
  );
}

const LAST = 20;

/** Says nothing until the last seconds. */
export function TimeLeft({ until }: { until: number }) {
  const seconds = useSecondsLeft(until);
  return (
    <p className="time-left" aria-live="polite">
      {seconds > 0 && seconds <= LAST && (
        <>
          <span aria-hidden="true">{seconds} {seconds === 1 ? "second" : "seconds"} left</span>
          {/* Read out once, not every second. */}
          <span className="spoken">{LAST} seconds left to lock it in.</span>
        </>
      )}
    </p>
  );
}
