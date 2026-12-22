// Turns text copied from a screen into values. When a text could mean two things, the answer is null.
import type { Taxes } from "./types";

// Letters, digits and the marks that are part of letters, in any alphabet.
const bare = (text: string) => text.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, "");

/** The text if there is anything to read in it, otherwise null. */
export const visible = (text: string | null) => (text && bare(text) ? text.trim() : null);

export const sameName = (a: string, b: string) => bare(a) !== "" && bare(a) === bare(b);

/** Whether `name` appears somewhere in `text`. */
export const mentions = (text: string, name: string) => bare(name) !== "" && bare(text).includes(bare(name));

/** Ride types and rooms: "Uber X", "UberX" and "X" are one thing in the Uber app. */
export function sameOption(a: string, b: string, appName: string): boolean {
  const app = bare(appName);
  const forms = (name: string) => {
    const full = bare(name);
    return [full, full.startsWith(app) ? full.slice(app.length) : full].filter(Boolean);
  };
  return forms(a).some(form => forms(b).includes(form));
}

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september",
  "october", "november", "december"];
const WEEKDAY = /^(?:mon|tue|wed|thu|fri|sat|sun)(?:day|sday|nesday|rsday|urday)?\b\.?,?\s*/;

export type ScreenDate = { month: number; day: number; year: number | null };

function realDate(day: number, month: number, year: number | null): ScreenDate | null {
  // With no year, 29 February is possible, so a leap year stands in.
  const date = new Date(Date.UTC(year ?? 2028, month - 1, day));
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? { month, day, year } : null;
}

function monthNumber(word: string): number {
  return MONTHS.findIndex(month => word === month || word === month.slice(0, 3)) + 1;
}

/** English month names, ISO dates, and number-only dates with one possible reading. */
export function readDate(text: string): ScreenDate | null {
  const plain = text.trim().toLowerCase().replace(WEEKDAY, "");
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(plain);
  if (iso) return realDate(Number(iso[3]), Number(iso[2]), Number(iso[1]));

  const numbers = /^(\d{1,2})([./-])(\d{1,2})(?:\2(\d{4}))?$/.exec(plain);
  if (numbers) {
    const [a, b] = [Number(numbers[1]), Number(numbers[3])];
    const year = numbers[4] ? Number(numbers[4]) : null;
    const readings = [realDate(a, b, year), a === b ? null : realDate(b, a, year)].filter(d => d !== null);
    return readings.length === 1 ? readings[0] : null;
  }

  const dayFirst = /^(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]+)\.?(?:,?\s+(\d{4}))?$/.exec(plain);
  const monthFirst = /^([a-z]+)\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?$/.exec(plain);
  const [day, word, year] = dayFirst ? [dayFirst[1], dayFirst[2], dayFirst[3]]
    : monthFirst ? [monthFirst[2], monthFirst[1], monthFirst[3]] : [];
  const month = word ? monthNumber(word) : 0;
  return month ? realDate(Number(day), month, year ? Number(year) : null) : null;
}

/** "2026-12-28" as "28 Dec 2026". */
export function writeDate(iso: string): string {
  const [year, month, day] = iso.split("-").map(Number);
  const name = MONTHS[month - 1].slice(0, 3);
  return `${day} ${name[0].toUpperCase()}${name.slice(1)} ${year}`;
}

const PARTY = /(?<![\p{L}\p{N}]|\d[.,])(\d{1,2})\s*(guests?|adults?|child(?:ren)?|rooms?|nights?)(?!\p{L})/gu;
const BETWEEN = /^(?:[\s·•,;|/&+.–—-]|\b(?:and|with|for)\b)*$/;

/** How many people: "2 guests", or adults plus children. Rooms and nights don't count. */
export function readGuests(text: string): number | null {
  const lower = text.toLowerCase();
  const counts: Record<string, number> = {};
  for (const [, number, word] of lower.matchAll(PARTY)) {
    const kind = word[0]; // g, a, c, r or n
    if (kind in counts) return null;
    counts[kind] = Number(number);
  }
  if (!BETWEEN.test(lower.replace(PARTY, " "))) return null;
  const { g: guests, a: adults, c: children } = counts;
  if (guests !== undefined) return adults === undefined && children === undefined && guests > 0 ? guests : null;
  return adults ? adults + (children ?? 0) : null;
}

const TAX = String.raw`(?:tax(?:es)?|vat|gst)\b`;
const FEES = String.raw`(?:fees?|charges?)`;
const AND = String.raw`\s*(?:and|&|,|\+|plus)\s*`;
const PLUS = String.raw`(?:\+|\bplus\b)`;
// An amount with its currency mark or code: "₦12,000", "NGN 12,000", "US$12".
const AMOUNT = String.raw`[^a-z+]*(?:[a-z]{1,3}(?=[^a-z\d+]*\d)[^a-z+]*)?`;
const PLUS_TAX = String.raw`(?:(?:in|of)\s+)?(?:${FEES}${AND})?(?:(?:applicable|local)\s+)?${TAX}`;
const EXCLUDED = [
  // "+ taxes", "+₦12,000 taxes and fees", "₦5,000 plus taxes", "Room + ₦500 tax"
  String.raw`(?:^\W*|\d\s*)${PLUS}${AMOUNT}${PLUS_TAX}`,
  String.raw`${PLUS}(?=[^a-z+]*(?:[a-z]{1,3}[^a-z+]*)?\d)${AMOUNT}${PLUS_TAX}`,
  String.raw`\b(?:excl(?:uding|udes?|uded)?\.?|before|without|not including|(?:does not|doesn't|do not|don't) include)\s+(?:\w+\s+){0,2}?${TAX}`,
  String.raw`\b${TAX}(?:${AND}(?:other\s+)?${FEES})?(?:\s+(?:are|is))?\s+(?:not\s+incl(?:uded)?|(?:aren't|isn't)\s+included|excluded|extra)\b`,
].map(source => new RegExp(source));
const INCLUDED = [
  String.raw`\b(?:includes?|including|incl\.?|inclusive of)\s+(?:all\s+)?(?:${FEES}${AND})?(?:(?:applicable|local)\s+)?${TAX}`,
  String.raw`\b${TAX}(?:${AND}${FEES})?(?:\s+(?:are|is))?[\s-]+(?:included|inclusive)\b`,
].map(source => new RegExp(source));
const DOUBT = /\b(?:not|no|may|might|some|except)\b|n't/;

export function readTaxes(text: string | null): Taxes {
  const plain = (text ?? "").toLowerCase().replaceAll("’", "'");
  if (EXCLUDED.some(pattern => pattern.test(plain))) return "excluded";
  if (DOUBT.test(plain)) return "not_shown";
  return INCLUDED.some(pattern => pattern.test(plain)) ? "included" : "not_shown";
}
