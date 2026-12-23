import { useState } from "react";
import { formatPrice, splitFare } from "../../shared/money";
import { splitWords } from "./words";

const FEWEST = 2;
const MOST = 8;
const within = (riders: number) => Math.min(MOST, Math.max(FEWEST, riders));

type Props = { fare: number; currency: string; players: number; booker: string | null };

export function FairSplit({ fare, currency, players, booker }: Props) {
  const [riders, setRiders] = useState(within(players));
  const split = splitFare(fare, riders, currency);
  const each = split && formatPrice(split.eachMinor, currency);
  const rest = split && formatPrice(split.bookerMinor, currency);

  return (
    <section>
      <h2>Split the fare</h2>
      <div aria-live="polite">
        {each && rest ? (
          <>
            <p className="share-of">{each} each</p>
            {splitWords(riders, each, rest, booker).map(line => (
              <p key={line}>{line}</p>
            ))}
          </>
        ) : (
          <p>This fare is too small to split {riders} ways.</p>
        )}
      </div>
      <div className="stepper">
        {/* Not `disabled` at the ends: that would throw the keyboard off the button being pressed. */}
        <button type="button" aria-label="Fewer riders" aria-disabled={riders === FEWEST}
          onClick={() => setRiders(within(riders - 1))}>
          −
        </button>
        <span>{riders} riders</span>
        <button type="button" aria-label="More riders" aria-disabled={riders === MOST}
          onClick={() => setRiders(within(riders + 1))}>
          +
        </button>
      </div>
    </section>
  );
}
