const CLOCK = /^\s*(\d{1,2}):([0-5]\d)\s*([ap]\.?m\.?)?\s*$/i;
const HALF_DAY = 12 * 60;

/**
 * Minutes from GO's minute to the clock on screen, in the range -360 < x <= 360.
 * AM and PM are ignored, as many clocks hide them. NaN if the clock can't be read.
 */
export function clockOffset(clock: string, tzOffsetMin: number, goAt: number): number {
  const match = CLOCK.exec(clock);
  if (!match) return NaN;
  const hour = Number(match[1]);
  if (match[3] ? hour < 1 || hour > 12 : hour > 23) return NaN;
  const shown = (hour % 12) * 60 + Number(match[2]);
  const go = Math.floor(goAt / 60_000) + tzOffsetMin;
  const ahead = (((shown - go) % HALF_DAY) + HALF_DAY) % HALF_DAY;
  return ahead > HALF_DAY / 2 ? ahead - HALF_DAY : ahead;
}
