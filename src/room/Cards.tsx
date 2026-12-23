import type { CSSProperties } from "react";
import { formatPrice } from "../../shared/money";
import { aside, difference, type Price, type Result } from "./words";

function Front({ price, result }: { price: Price; result: Result }) {
  const amount = formatPrice(price.amountMinor, price.currency);
  const more = difference(price, result);
  const from = aside(price);
  // The longer the price, the smaller it's set, so that it always fits the card.
  const size = { "--price": `${Math.min(26, 150 / amount.length)}cqw` } as CSSProperties;
  return (
    <div className="side front" style={size}>
      <span className="price">{amount}</span>
      <span className="who">{price.nickname}</span>
      {more && <span className="note more">{more}</span>}
      {/* Most prices come from a phone, so that's only said where there's nothing else to say. */}
      {(from !== "phone" || !more) && <span className="note">{from}</span>}
    </div>
  );
}

// Before the flip there is no result to draw, so there's nothing here for anyone to find.
export function Cards({ count, result }: { count: number; result: Result | null }) {
  const size = count < 3 ? "two" : count === 4 ? "four" : count > 4 ? "many" : "";
  const isLowest = (price?: Price) =>
    price && result?.verdict.kind === "different" && result.verdict.lowIds.includes(price.playerId);
  return (
    <ul className={["cards", size, result && "turned"].filter(Boolean).join(" ")} aria-hidden={!result}>
      {Array.from({ length: count }, (_, i) => {
        const price = result?.prices[i];
        return (
          <li key={i} className={isLowest(price) ? "card lowest" : "card"}>
            <div className="side back" />
            {result && price && <Front price={price} result={result} />}
          </li>
        );
      })}
    </ul>
  );
}
