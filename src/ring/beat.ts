// What the ring shows at a given moment. It depends on the time and nothing else,
// so every device with this page open turns its phones over together.

export const PHONES = 60;
export const BEAT_MS = 10_000;

const TURN_MS = 550;
const HIDE_FROM = 3_900;
const FILL_FROM = HIDE_FROM + TURN_MS;
const FILL_MS = 4_800;
const LOWER_COUNTS = [9, 1, 14, 4];

export type Beat = {
  turn: number; // 0 shows the back of every phone, 1 shows every screen
  present: number; // how many phones have arrived
  lower: ReadonlySet<number>; // the phones with the lower price
  still: boolean; // nothing moves until the next change
};

const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

export function beatAt(now: number): Beat {
  const beat = Math.floor(now / BEAT_MS);
  const ms = now - beat * BEAT_MS;
  const lower = lowerPhones(beat);
  if (ms < TURN_MS) return { turn: ease(ms / TURN_MS), present: PHONES, lower, still: false };
  if (ms < HIDE_FROM) return { turn: 1, present: PHONES, lower, still: true };
  if (ms < FILL_FROM) return { turn: 1 - ease((ms - HIDE_FROM) / TURN_MS), present: 0, lower, still: false };
  const present = Math.min(PHONES, Math.ceil(((ms - FILL_FROM) / FILL_MS) * PHONES));
  return { turn: 0, present, lower, still: present === PHONES };
}

export const revealed = (beat = 0): Beat => ({ turn: 1, present: PHONES, lower: lowerPhones(beat), still: true });

function lowerPhones(beat: number): Set<number> {
  const chosen = new Set<number>();
  const count = LOWER_COUNTS[beat % LOWER_COUNTS.length]!;
  let seed = (beat % 100_000) + 1;
  while (chosen.size < count) {
    seed = (seed * 48_271) % 2_147_483_647;
    chosen.add(seed % PHONES);
  }
  return chosen;
}
