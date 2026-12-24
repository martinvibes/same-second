export type Spot = { x: number; y: number; angle: number };

// Evenly spaced places around a rounded oval, clockwise from the top. `angle` points inwards.
export function ringSpots(width: number, height: number, count: number, squareness = 2.6): Spot[] {
  const steps = 1440;
  const a = width / 2;
  const b = height / 2;
  const outline: { x: number; y: number; along: number }[] = [];
  let along = 0;
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * 2 * Math.PI;
    const s = Math.sin(t);
    const c = -Math.cos(t);
    const x = a + Math.sign(s) * a * Math.abs(s) ** (2 / squareness);
    const y = b + Math.sign(c) * b * Math.abs(c) ** (2 / squareness);
    const last = outline.at(-1);
    if (last) along += Math.hypot(x - last.x, y - last.y);
    outline.push({ x, y, along });
  }

  const spots: Spot[] = [];
  let at = 0;
  for (let i = 0; i < count; i++) {
    const goal = (i / count) * along;
    while (outline[at + 1]!.along < goal) at++;
    const from = outline[at]!;
    const to = outline[at + 1]!;
    const share = to.along === from.along ? 0 : (goal - from.along) / (to.along - from.along);
    spots.push({
      x: from.x + (to.x - from.x) * share,
      y: from.y + (to.y - from.y) * share,
      angle: 0,
    });
  }
  return spots.map((spot, i) => {
    const before = spots[(i + count - 1) % count]!;
    const after = spots[(i + 1) % count]!;
    return { ...spot, angle: Math.atan2(after.y - before.y, after.x - before.x) + Math.PI / 2 };
  });
}

/** Where a ring's phones stand on a canvas of this size, how big they are, and how far the lowest ones step inwards. */
export function layOut(width: number, height: number, count: number) {
  // On a tall, narrow screen the ring squares off and its phones stay small, which leaves room for the words.
  const tall = width < height * 0.75;
  const each = (2 * (width + height) * (tall ? 0.94 : 0.86)) / count;
  const length = Math.min(each * 1.08, tall ? width * 0.09 : Infinity);
  const inset = length * 0.72;
  const spots = ringSpots(width - inset * 2, height - inset * 2, count, tall ? 6 : 2.6)
    .map(spot => ({ ...spot, x: spot.x + inset, y: spot.y + inset }));
  return { spots, size: { width: length / 2, length }, step: length * 0.16 };
}
