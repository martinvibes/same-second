import { useLayoutEffect, useRef } from "react";
import { formatPrice } from "../../shared/money";
import { useServerNow } from "../lib/serverClock";
import { usePrefersStill } from "../lib/still";

const STARTS_MS = 250; // after the flip, with the cards half turned
const COUNTS_MS = 1_100;

/**
 * The saving in the headline, counting up as the cards turn. The page holds the whole amount from the start and only the
 * drawing counts (see .amount), so it's read out once, nothing around it moves, and a late look finds it finished.
 */
export function Amount({ minor, currency, flippedAt }: { minor: number; currency: string; flippedAt: number }) {
  const { now } = useServerNow();
  const still = usePrefersStill();
  const amount = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const drawn = amount.current!.dataset;
    if (still) return;
    const step = minor % 100 === 0 ? 100 : 1; // no pence racing by on the way to a whole price
    let frame = 0;
    const draw = () => {
      const done = Math.max(0, (now() - flippedAt - STARTS_MS) / COUNTS_MS);
      if (done >= 1) return void delete drawn.count;
      drawn.count = formatPrice(Math.floor((minor * (1 - (1 - done) ** 3)) / step) * step, currency);
      frame = requestAnimationFrame(draw);
    };
    draw();
    return () => {
      cancelAnimationFrame(frame);
      delete drawn.count;
    };
  }, [minor, currency, flippedAt, now, still]);

  return <span className="amount" ref={amount}>{formatPrice(minor, currency)}</span>;
}
