import { useId, useState, type FormEvent, type ReactNode } from "react";
import { mismatch, type Edits } from "../../shared/match";
import { parsePrice } from "../../shared/money";
import type { Target } from "../../shared/types";
import { useAct } from "../lib/act";
import { Problem } from "../components/Problem";
import { Field, useFault } from "./Field";
import { Currency, LockIn, needsCurrency, placeOf, PriceBox } from "./PriceFields";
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
  const place = placeOf(problem);
  const at = (here: typeof place) => (place === here ? problem : null);
  const wrongPick = same === null ? at("option") : null; // later it's at the box for something else
  const pick = useFault<HTMLFieldSetElement>(wrongPick);
  const id = useId();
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
      <PriceBox value={priceText} onChange={setPriceText} problem={at("price")} />
      {asksCurrency && <Currency value={currency} onChange={setCurrency} problem={at("currency")} />}
      <fieldset className="pick list" ref={pick} aria-describedby={wrongPick ? id : undefined}>
        <legend>{title}</legend>
        <label>
          <input type="radio" name="option" checked={same === true} onChange={() => setSame(true)} />
          {optionName(target)}, as the {isRide ? "room" : "round"} asked
        </label>
        <label>
          <input type="radio" name="option" checked={same === false} onChange={() => setSame(false)} />
          Something else
        </label>
        <Problem id={id}>{wrongPick}</Problem>
      </fieldset>
      {same === false && (
        <>
          <Field label={`${title}, as you see it`} problem={at("option")} value={other}
            onChange={event => setOther(event.target.value)} />
          {!wrong && <p className="hint">We can only compare prices for the same {kind}.</p>}
        </>
      )}
      <LockIn notice={wontCompare(wrong, parsePrice(priceText)?.isRange)} busy={busy} problem={place ? null : problem}
        confirmBy={confirmBy}>
        {children}
      </LockIn>
    </form>
  );
}
