import type { FunctionReturnType } from "convex/server";
import { useId, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import type { api } from "../../convex/_generated/api";
import { draft, mismatch, usable, type Edits, type Question } from "../../shared/match";
import { parsePrice } from "../../shared/money";
import type { Field, RawReading, Target } from "../../shared/types";
import { useAct } from "../lib/act";
import { useHandOver } from "../lib/arrive";
import { Problem } from "../components/Problem";
import { useFault } from "./Field";
import { Currency, LockIn, needsCurrency, placeOf, PriceBox, TimeLeft } from "./PriceFields";
import { PriceForm } from "./TypePrice";
import { optionName, questionWords, wontCompare } from "./words";
import "./room.css";
import "./reveal.css";

type View = NonNullable<FunctionReturnType<typeof api.rooms.view>>;
export type Mine = NonNullable<NonNullable<View["round"]>["mine"]>;

type Props = {
  target: Target;
  mine: Mine;
  shot: string | null; // the picture they sent, if this tab still has it
  onConfirm: (edits: Edits) => Promise<unknown>;
  onSendAnother: (() => void) | null; // null once the 90 seconds are up
  sending: boolean; // another one is on its way
};

export function CheckYours(props: Props) {
  const { mine, shot } = props;
  return (
    <main className="scene">
      <div className="scene-body">
        <div className="yours">
          {/* A new screenshot is a new attempt, and nothing answered about the last one carries over. */}
          <Check key={mine.attempt} {...props} />
          {shot && <img className="shot" src={shot} alt="Your screenshot" />}
        </div>
      </div>
    </main>
  );
}

function Check({ target, mine, onConfirm, onSendAnother, sending }: Props) {
  const [picked, setPicked] = useState<number>();
  const { confirmBy } = mine;
  const raw = usable(mine.raw);
  const another = (onSendAnother || sending) && <SendAnother sending={sending} onPress={onSendAnother} />;

  if (!raw) {
    return (
      <div className="reading">
        <h1>We couldn’t read that one.</h1>
        <p className="lead">Type the price and it still counts.</p>
        <PriceForm target={target} onSend={onConfirm} confirmBy={confirmBy}>{another}</PriceForm>
      </div>
    );
  }

  // Unless one price is clearly for what the room asked, only they know which is theirs.
  const theyPick = draft(target, raw).offerIndex === null;
  return (
    <div className="reading">
      <h1>{theyPick ? "Which price is yours?" : "Is this your price?"}</h1>
      {theyPick && (
        <>
          <p className="lead">The {target.kind === "ride" ? "room" : "round"} asked for {optionName(target)}.</p>
          <Offers offers={raw.offers} picked={picked} onPick={setPicked} />
        </>
      )}
      {theyPick && picked === undefined ? (
        <>
          <div className="also">{another}</div>
          {confirmBy && <TimeLeft until={confirmBy} />}
        </>
      ) : (
        <Confirm key={picked} target={target} raw={raw} picked={picked} confirmBy={confirmBy} onConfirm={onConfirm}>
          {another}
        </Confirm>
      )}
    </div>
  );
}

/** Keeps room for the longer of its two texts, so nothing moves when they change places. */
function SendAnother({ sending, onPress }: { sending: boolean; onPress: (() => void) | null }) {
  const button = useHandOver();
  return (
    <button ref={button} type="button" className="quiet either" aria-busy={sending} aria-disabled={sending}
      onClick={() => !sending && onPress?.()}>
      <span aria-hidden={sending}>Send another screenshot</span>
      <span aria-hidden={!sending}>Sending your new screenshot…</span>
    </button>
  );
}

type OffersProps = { offers: RawReading["offers"]; picked?: number; onPick: (index: number) => void };

function Offers({ offers, picked, onPick }: OffersProps) {
  return (
    <fieldset className="pick list offers" aria-label="Prices on your screen">
      {offers.map(({ option, priceText }, i) => (
        <label key={i}>
          <input type="radio" name="offer" checked={picked === i} onChange={() => onPick(i)} />
          <span>{option?.trim() || "No name"}</span>
          <b>{priceText?.trim() || "No price"}</b>
        </label>
      ))}
    </fieldset>
  );
}

type ConfirmProps = Pick<Props, "target" | "onConfirm"> & {
  raw: RawReading; picked?: number; confirmBy: number | null; children: ReactNode;
};

/** One price: what was read, whatever the screen left open, and the button. */
function Confirm({ target, raw, picked, confirmBy, onConfirm, children }: ConfirmProps) {
  const read = draft(target, raw, picked);
  const [typed, setTyped] = useState<string | null>(null); // null until they change the price
  const [answers, setAnswers] = useState<Partial<Record<Field, boolean>>>({});
  const [missing, setMissing] = useState<Field>(); // the first question without an answer, at the last press
  const [currency, setCurrency] = useState("");
  const { act, busy, problem } = useAct();

  const text = typed ?? read.priceText ?? "";
  const unreadable = parsePrice(read.priceText ?? "") === null;
  const vague = needsCurrency(text);
  // "Is it in US dollars?" is about the sign on the screen. For any other sign, they choose from the list.
  const asksSign = vague && parsePrice(text)?.currency === read.currency;
  const questions = read.questions.filter(q => q.field !== "currency" || asksSign);
  const signAsked = questions.some(q => q.field === "currency");
  const picksCurrency = vague && (!signAsked || answers.currency === false);

  const boxed = typed !== null || unreadable;
  const place = placeOf(problem);
  const at = (here: typeof place) => (place === here ? problem : null);
  const shown = { price: boxed, currency: picksCurrency, question: missing !== undefined, option: false };

  const edits: Edits = { answers: Object.fromEntries(questions.map(q => [q.field, answers[q.field]])) };
  if (picked !== undefined) edits.offerIndex = picked;
  if (typed !== null) edits.priceText = typed;
  if (picksCurrency && currency) edits.currency = currency;

  function send(event: FormEvent) {
    event.preventDefault();
    setMissing(questions.find(q => answers[q.field] === undefined)?.field);
    void act(() => onConfirm(edits));
  }

  return (
    <form onSubmit={send} noValidate>
      {boxed ? (
        <PriceBox value={text} onChange={setTyped} focused={!unreadable} problem={at("price")}
          note="If you change it, everyone sees “typed by hand” beside your price." />
      ) : (
        // In the list of prices, the one they picked is already on show.
        picked === undefined && (
          <p className="read-price" style={{ "--letters": text.length } as CSSProperties}>{text}</p>
        )
      )}
      {questions.length > 0 && (
        <ul className="questions">
          {questions.map(question => (
            <Ask key={question.field} target={target} question={question} answer={answers[question.field]}
              problem={question.field === missing && answers[missing] === undefined ? at("question") : null}
              onAnswer={yes => setAnswers({ ...answers, [question.field]: yes })} />
          ))}
        </ul>
      )}
      {picksCurrency && <Currency value={currency} onChange={setCurrency} problem={at("currency")} />}
      <LockIn notice={wontCompare(mismatch(target, raw, edits), parsePrice(text)?.isRange)} busy={busy}
        problem={place && shown[place] ? null : problem} confirmBy={confirmBy}>
        {!boxed && (
          <button type="button" className="quiet" onClick={() => setTyped(text)}>Change the price</button>
        )}
        {children}
      </LockIn>
    </form>
  );
}

type AskProps = {
  target: Target; question: Question; answer?: boolean; problem: string | null; onAnswer: (yes: boolean) => void;
};

function Ask({ target, question, answer, problem, onAnswer }: AskProps) {
  const id = useId();
  const { ask, compare } = questionWords(question, target);
  const place = useFault<HTMLLIElement>(problem);
  return (
    <li ref={place}>
      <div>
        <b id={id}>{ask}</b>
        <div id={`${id}-compare`}>{compare.map(line => <p key={line}>{line}</p>)}</div>
      </div>
      <fieldset className="pick" aria-labelledby={id} aria-describedby={problem ? `${id}-wrong ${id}-compare` : `${id}-compare`}>
        {[true, false].map(yes => (
          <label key={String(yes)}>
            <input type="radio" name={id} checked={answer === yes} onChange={() => onAnswer(yes)} />
            {yes ? "Yes" : "No"}
          </label>
        ))}
      </fieldset>
      <Problem id={`${id}-wrong`}>{problem}</Problem>
    </li>
  );
}
