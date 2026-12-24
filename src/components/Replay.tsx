import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from "react";
import { api } from "../../convex/_generated/api";
import { formatPrice } from "../../shared/money";
import { mentions, writeDate } from "../../shared/screenText";
import "./replay.css";

export type Recording = NonNullable<FunctionReturnType<typeof api.recordings.current>>;

const HOLD_MS = 8_000; // how long the prices stay up before it starts again
const LEAD_MS = 4_000; // it opens this long before the flip, so that's the first thing a visitor sees

const and = new Intl.ListFormat("en-GB", { type: "conjunction" });

type Moving = { still: boolean; paused: boolean };

type Props = Moving & { instead: (known: boolean) => ReactNode };

/** One real round, played over and over at the speed it happened. `instead` until it's known that there is one. */
export function Replay({ instead, ...moving }: Props) {
  const recording = useQuery(api.recordings.current);
  return recording ? <Played recording={recording} {...moving} /> : instead(recording === null);
}

/** Milliseconds after GO. Changes at each second and each thing that happened, and stays put while not playing. */
function usePlayhead({ prices, revealMs }: Recording, playing: boolean): number {
  const [at, setAt] = useState(Math.max(0, revealMs - LEAD_MS));
  const stoppedAt = useRef(at);
  useEffect(() => {
    if (!playing) return;
    const whole = revealMs + HOLD_MS;
    const begun = performance.now() - stoppedAt.current;
    const position = () => (performance.now() - begun) % whole;
    let timer: ReturnType<typeof setTimeout>;
    const step = () => {
      const now = position();
      setAt(now);
      const second = (Math.floor(now / 1000) + 1) * 1000;
      const next = [...prices.map(p => p.lockedMs), revealMs, second, whole].filter(ms => ms > now);
      timer = setTimeout(step, Math.ceil(Math.min(...next) - now));
    };
    step();
    return () => {
      clearTimeout(timer);
      stoppedAt.current = position();
    };
  }, [prices, revealMs, playing]);
  return at;
}

function outcome({ verdict: { kind, currency, gapMinor, gapPct }, prices }: Recording) {
  if (kind === "same") return `Same price on ${prices.length === 2 ? "both" : `all ${prices.length}`}`;
  return `${formatPrice(gapMinor, currency)} apart${gapPct ? `, ${gapPct}%` : ""}`;
}

export const alsoPlayed = (count: number) =>
  count === 1 ? "1 more person played and wasn’t compared." : `${count} more people played and weren’t compared.`;

const clock = (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;

function Played({ recording, still, paused }: Moving & { recording: Recording }) {
  const { appName, option, date, prices, revealMs, verdict, leftOut } = recording;
  const playhead = usePlayhead(recording, !still && !paused);
  const at = still ? revealMs : playhead;
  const turned = at >= revealMs;
  const price = (amountMinor: number) => formatPrice(amountMinor, verdict.currency);

  return (
    <figure className="replay">
      <div aria-hidden="true">
        <ul className={turned ? "turned" : undefined}>
          {prices.map(({ name, amountMinor, lockedMs, lowest }) => (
            <li key={name} className={[at >= lockedMs && "in", turned && lowest && "lowest"].filter(Boolean).join(" ")}>
              <span className="device">
                <span className="back" />
                <span className="face" style={{ "--letters": price(amountMinor).length } as CSSProperties}>
                  {price(amountMinor)}
                </span>
              </span>
              {name}
            </li>
          ))}
        </ul>
        <p className="replay-line">{turned ? outcome(recording) : `${clock(at)} after GO`}</p>
      </div>
      <figcaption>
        <b>Recorded {writeDate(date)}.</b> {mentions(option, appName) ? option : `${appName} ${option}`}.
        <span className="unseen">
          {" "}{and.format(prices.map(p => `${p.name} ${price(p.amountMinor)}`))}. {outcome(recording)}.
        </span>
        {leftOut > 0 && ` ${alsoPlayed(leftOut)}`}
      </figcaption>
    </figure>
  );
}
