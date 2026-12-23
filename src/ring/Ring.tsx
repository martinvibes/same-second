import { useEffect, useRef } from "react";
import { type Beat, PHONES, beatAt, revealed } from "./beat";
import { type Spot, ringSpots } from "./geometry";
import { BLACK, LOWEST, NOW, type Size, WHITE, fit, paintPhones } from "./paint";

type Props = { playing: boolean; now?: () => number };

// The home page's ring. `now` decides everything it shows, so two devices with the same time match.
export function Ring({ playing, now = Date.now }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const last = useRef<Beat>(null); // stays on screen while paused

  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx) return;

    let spots: Spot[] = [];
    let size: Size = { width: 0, length: 0 };
    let frame = 0;
    let shown = "";

    const show = (beat: Beat) => {
      const key = `${beat.turn}/${beat.present}/${[...beat.lower].join()}`;
      if (key === shown) return;
      shown = key;
      last.current = beat;
      paintBeat(ctx, spots, size, beat);
    };

    const measure = () => {
      const { width, height } = fit(el, ctx);
      // On a tall, narrow screen the ring squares off, which leaves room for the words.
      const tall = width < height * 0.75;
      const each = (2 * (width + height) * (tall ? 0.94 : 0.86)) / PHONES;
      size = { width: each * 0.54, length: each * 1.08 };
      const inset = size.length * 0.72;
      spots = ringSpots(width - inset * 2, height - inset * 2, PHONES, tall ? 6 : 2.6).map((spot) => ({
        ...spot,
        x: spot.x + inset,
        y: spot.y + inset,
      }));
      shown = "";
      show(playing ? beatAt(now()) : (last.current ?? revealed()));
    };

    const tick = () => {
      show(beatAt(now()));
      frame = requestAnimationFrame(tick);
    };

    const watcher = new ResizeObserver(measure);
    watcher.observe(el);
    if (playing) frame = requestAnimationFrame(tick);
    return () => {
      watcher.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [playing, now]);

  return <canvas ref={canvas} className="ring" aria-hidden="true" />;
}

function paintBeat(ctx: CanvasRenderingContext2D, spots: Spot[], size: Size, { turn, present, lower }: Beat) {
  const facing = turn > 0.5;
  const squash = Math.max(0.04, Math.abs(Math.cos(turn * Math.PI)));
  paintPhones(ctx, spots, size, (i) => {
    if (!facing) return i < present ? { fill: BLACK, camera: NOW, squash } : { fill: BLACK, alpha: 0.14, squash };
    if (!lower.has(i)) return { fill: BLACK, screen: WHITE, squash };
    return { fill: BLACK, screen: LOWEST, squash, inwards: (turn - 0.5) * 2 * size.length * 0.32 };
  });
}
