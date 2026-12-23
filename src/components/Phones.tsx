// A small drawing of a row of phones: face down, counting, or showing their prices.
export type PhoneState = "down" | "now" | "price" | "lowest";

export function Phones({ states }: { states: PhoneState[] }) {
  return (
    <svg className="phones" viewBox={`0 0 ${states.length * 56 - 12} 88`} aria-hidden="true">
      {states.map((state, i) => (
        <g key={i} transform={`translate(${i * 56} 0)`}>
          <rect width="44" height="88" rx="11" />
          {state === "down" ? (
            <circle cx="13" cy="14" r="5" className="camera" />
          ) : (
            <rect x="4" y="4" width="36" height="80" rx="7.5" className={state} />
          )}
        </g>
      ))}
    </svg>
  );
}
