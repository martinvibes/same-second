// Which dates a stay can have. Nothing here asks what day it is: `today` is given, as "2027-01-05".
const DAY_MS = 86_400_000;

// Days since 1970, or null if there's no such date (2027-02-30).
function day(date: string): number | null {
  const ms = Date.parse(`${date}T00:00:00Z`);
  const real = /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(ms) && new Date(ms).toISOString().startsWith(date);
  return real ? ms / DAY_MS : null;
}

export type StayProblem = { problem: string; field: "checkIn" | "checkOut" };

export function checkInProblem(checkIn: string, today: string): StayProblem | null {
  const field = "checkIn";
  const first = day(checkIn);
  if (first === null) return { field, problem: "Choose the check-in date." };
  // Yesterday is allowed: for someone further west it's still today.
  return first < day(today)! - 1 ? { field, problem: "Choose a check-in date that hasn't passed." } : null;
}

/** `checkIn` has to be a real date. */
export function checkOutProblem(checkIn: string, checkOut: string): StayProblem | null {
  const field = "checkOut";
  const last = day(checkOut);
  if (last === null) return { field, problem: "Choose the check-out date." };
  const nights = last - day(checkIn)!;
  if (nights <= 0) return { field, problem: "Choose a check-out date after the check-in date." };
  return nights > 30 ? { field, problem: "Choose 30 nights or fewer." } : null;
}

export const possibleGuests = (guests: number) => Number.isInteger(guests) && guests >= 1 && guests <= 12;
