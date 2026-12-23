import { useEffect, useRef } from "react";
import { PHONES } from "./beat";
import { ringSpots } from "./geometry";
import { BLACK, NOW, WHITE, fit, paintPhones } from "./paint";

// How many phones stay lit when `leftMs` of `wholeMs` remain. The last one goes out at zero.
export const litPhones = (leftMs: number, wholeMs: number) =>
  Math.min(PHONES, Math.max(0, Math.ceil((leftMs / wholeMs) * PHONES)));

// A round clock for the countdown and for the time left to send. Phones go out clockwise from the top.
export function Dial({ lit, dark = false }: { lit: number; dark?: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx) return;

    const watcher = new ResizeObserver(() => {
      const { width, height } = fit(el, ctx);
      const length = width * 0.085;
      const inset = length * 0.6;
      const spots = ringSpots(width - inset * 2, height - inset * 2, PHONES, 2).map((spot) => ({
        ...spot,
        x: spot.x + inset,
        y: spot.y + inset,
      }));
      paintPhones(ctx, spots, { width: length * 0.5, length }, (i) => {
        if (i >= PHONES - lit) return { fill: dark ? NOW : BLACK };
        return dark ? { fill: WHITE, alpha: 0.22 } : { fill: BLACK, alpha: 0.14 };
      });
    });
    watcher.observe(el);
    return () => watcher.disconnect();
  }, [lit, dark]);

  return <canvas ref={canvas} className="ring" aria-hidden="true" />;
}
