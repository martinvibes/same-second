import type { Spot } from "./geometry";

export const BLACK = "#000";
export const WHITE = "#fff";
export const NOW = "#ffc400";
export const LOWEST = "#00a45f";

export type Size = { width: number; length: number };
type Look = { fill: string; screen?: string; camera?: string; alpha?: number; inwards?: number; squash?: number };

// Matches the canvas to its size on the page and returns that size, with sharp pixels.
export function fit(canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D) {
  const { width, height } = canvas.getBoundingClientRect();
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  return { width, height };
}

export function paintPhones(ctx: CanvasRenderingContext2D, spots: Spot[], size: Size, look: (i: number) => Look) {
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.restore();

  const { width: w, length: l } = size;
  const corner = w * 0.26;
  const rim = w * 0.1;
  spots.forEach((spot, i) => {
    const { fill, screen, camera, alpha = 1, inwards = 0, squash = 1 } = look(i);
    ctx.save();
    ctx.translate(spot.x, spot.y);
    ctx.rotate(spot.angle - Math.PI / 2);
    ctx.translate(0, inwards);
    ctx.scale(squash, 1);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.roundRect(-w / 2, -l / 2, w, l, corner);
    ctx.fill();
    if (screen) {
      ctx.fillStyle = screen;
      ctx.beginPath();
      ctx.roundRect(-w / 2 + rim, -l / 2 + rim, w - rim * 2, l - rim * 2, corner - rim);
      ctx.fill();
    }
    if (camera) {
      ctx.fillStyle = camera;
      ctx.beginPath();
      ctx.arc(-w * 0.2, -l / 2 + w * 0.32, w * 0.11, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  });
}
