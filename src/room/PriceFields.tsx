// The parts shared by checking a price and typing one.
import { useEffect, useId, useRef, type ReactNode } from "react";
import { parsePrice } from "../../shared/money";
import { useSecondsLeft } from "../lib/when";

/** Whether this is a price whose currency only the person can know, like "$9" or "9800". */
export const needsCurrency = (text: string) => parsePrice(text)?.certain === false;

type Box = { value: string; onChange: (text: string) => void; note?: string; focused?: boolean };

export function PriceBox({ value, onChange, note, focused = false }: Box) {
  const id = useId();
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!focused) return;
    box.current?.focus();
    box.current?.select();
  }, [focused]);
  return (
    <>
      <label className="field">
        <span>Price, as you see it</span>
        <input ref={box} value={value} onChange={event => onChange(event.target.value)} autoComplete="off"
          spellCheck={false} aria-describedby={note && id} />
      </label>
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
export function Currency({ value, onChange }: { value: string; onChange: (code: string) => void }) {
  const id = useId();
  return (
    <>
      <label className="field">
        <span>Currency</span>
        <select value={value} onChange={event => onChange(event.target.value)} aria-describedby={id}>
          <option value="">Choose</option>
          {[...COMMON, ...REST].map(code => <option key={code} value={code}>{names.of(code)} ({code})</option>)}
        </select>
      </label>
      {/* The others' currency is a secret until every price is locked in, so this can't say more. */}
      <p className="hint" id={id}>We can only compare prices in the same currency.</p>
    </>
  );
}

type End = {
  notice: string | null; busy: boolean; problem: string | null; confirmBy?: number | null; children?: ReactNode;
};

/** How both forms end: what to know first, the button, why it was refused, what else can be done, and the time left. */
export function LockIn({ notice, busy, problem, confirmBy, children }: End) {
  return (
    <>
      <p className="notice" aria-live="polite">{notice}</p>
      <button type="submit" className="button wide" disabled={busy}>Lock it in</button>
      {problem && <p className="refused" role="alert">{problem}</p>}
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
