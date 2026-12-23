import type { Target } from "../../shared/types";
import { checks, labelsLeft, leftOut, type Result } from "./words";

const Mark = ({ sure }: { sure: boolean }) => (
  <svg viewBox="0 0 20 20" aria-hidden="true">
    <path d={sure ? "M4 10.5l4 4 8-9" : "M5 10h10"} />
  </svg>
);

/** What was compared. A tick is only for what every screen showed; the rest gets a dash. */
export function Checked({ target, result, meId }: { target: Target; result: Result; meId: string }) {
  const labelled = result.prices.filter(p => labelsLeft(p).length > 0);
  return (
    <section>
      <h2>What we compared</h2>
      <ul className="checks">
        {checks(target, result.verdict).map(({ same, detail, sure }) => (
          <li key={same} className={sure ? "sure" : undefined}>
            <Mark sure={sure} />
            <span>
              {same}
              <small>{detail}</small>
            </span>
          </li>
        ))}
        {leftOut(result, meId).map(line => (
          <li key={line}>
            <Mark sure={false} />
            <span>{line}</span>
          </li>
        ))}
        {labelled.map(price => (
          <li key={price.playerId}>
            <Mark sure={false} />
            <span>
              {price.nickname}’s screen said {labelsLeft(price).map(label => `“${label}”`).join(", ")}.
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
