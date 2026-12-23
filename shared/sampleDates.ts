// The stay for a hotel of ours: one night, on the first Wednesday at least 21 days ahead. UTC dates.
const DAY_MS = 86_400_000;
const WEDNESDAY = 3;

export function sampleDates(now: number): { checkIn: string; checkOut: string } {
  const soonest = now + 21 * DAY_MS;
  const wait = (WEDNESDAY - new Date(soonest).getUTCDay() + 7) % 7;
  const night = (days: number) => new Date(soonest + (wait + days) * DAY_MS).toISOString().slice(0, 10);
  return { checkIn: night(0), checkOut: night(1) };
}
