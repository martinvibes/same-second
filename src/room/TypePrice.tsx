import { useState, type FormEvent, type ReactNode } from "react";
import { mismatch, type Edits } from "../../shared/match";
import { parsePrice } from "../../shared/money";
import type { Target } from "../../shared/types";
import { useAct } from "../lib/act";
import { Currency, LockIn, needsCurrency, PriceBox } from "./PriceFields";
import { optionName, wontCompare } from "./words";
import "./room.css";
import "./reveal.css";

type Send = (edits: Edits) => Promise<unknown>;
type Props = { target: Target; onSend: Send; confirmBy?: number | null; onBack?: () => void };

export function TypePrice({ target, onSend, confirmBy, onBack }: Props) {
  return (
    <main className="scene">
      <div className="scene-body">
        <div className="ask">
          <h1>What price do you see?</h1>
          <PriceForm target={target} onSend={onSend} confirmBy={confirmBy}>
            {onBack && <button type="button" className="quiet" onClick={onBack}>Back</button>}
          </PriceForm>
        </div>
      </div>
    </main>
  );
}

type Form = { target: Target; onSend: Send; confirmBy?: number | null; children?: ReactNode };

/** A price with no reading behind it, so the ride type or room has to be asked too. */
export function PriceForm({ target, onSend, confirmBy, children }: Form) {
  const [priceText, setPriceText] = useState("");
  const [currency, setCurrency] = useState("");
  const [same, setSame] = useState<boolean | null>(null); // whether it's what the room asked for
  const [other, setOther] = useState("");
  const { act, busy, problem } = useAct();
  const asksCurrency = needsCurrency(priceText);
  const isRide = target.kind === "ride";
  const kind = isRide ? "ride type" : "room";
  const title = isRide ? "Ride type" : "Room";

  const edits: Edits = { priceText };
  if (asksCurrency && currency) edits.currency = currency;
  if (same !== null) edits.option = same ? target.option : other;
  const wrong = mismatch(target, null, edits);

  function send(event: FormEvent) {
    event.preventDefault();
    void act(() => onSend(edits));
  }

  return (
    <form onSubmit={send} noValidate>
      <PriceBox value={priceText} onChange={setPriceText} />
      {asksCurrency && <Currency value={currency} onChange={setCurrency} />}
      <fieldset className="pick list">
        <legend>{title}</legend>
        <label>
          <input type="radio" name="option" checked={same === true} onChange={() => setSame(true)} />
          {optionName(target)}, as the {isRide ? "room" : "round"} asked
        </label>
        <label>
          <input type="radio" name="option" checked={same === false} onChange={() => setSame(false)} />
          Something else
        </label>
      </fieldset>
      {same === false && (
        <>
          <label className="field">
            <span>{title}, as you see it</span>
            <input value={other} onChange={event => setOther(event.target.value)} autoComplete="off" />
          </label>
          {!wrong && <p className="hint">We can only compare prices for the same {kind}.</p>}
        </>
      )}
      <LockIn notice={wontCompare(wrong, parsePrice(priceText)?.isRange)} busy={busy} problem={problem} confirmBy={confirmBy}>
        {children}
      </LockIn>
    </form>
  );
}
