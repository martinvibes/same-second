// Turns text copied from a screen into values. When a text could mean two things, the answer is null.
import { parsePrice } from "./money";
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
const WEEKDAY = /^(?:(?:mon|fri|sun)(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:r(?:s(?:day)?)?)?|sat(?:urday)?)\b\.?,?\s*/;

export type ScreenDate = { month: number; day: number; year: number | null };

function realDate(day: number, month: number, year: number | null): ScreenDate | null {
  // With no year, 29 February is possible, so a leap year stands in.
  const date = new Date(Date.UTC(year ?? 2028, month - 1, day));
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? { month, day, year } : null;
}

function monthNumber(word: string): number {
  if (word === "sept") return 9;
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

// "taxes", "VAT and charges", "fees & taxes"
const TAXES = "(?:(?:fees?|charges?) ?(?:and|&) ?)?(?:tax(?:es)?|vat|gst)(?: ?(?:and|&) ?(?:fees?|charges?))?";
const INCLUDED = new RegExp(`^(?:(?:price|total) )?(?:(?:includes?|including|incl\\.?|inclusive of) (?:all )?${TAXES}`
  + `|${TAXES}(?: (?:are|is))? (?:included|inclusive))$`, "i");
const EXCLUDED = new RegExp(`^(?:(?:excludes?|excluding|excl\\.?|not including|does not include) ${TAXES}`
  + `|${TAXES}(?: (?:are|is))? (?:not included|excluded|extra))$`, "i");
const PLUS = new RegExp(`^(?:\\+|plus(?= )) ?(?:(.*?) )??${TAXES}$`, "i");

/** Only a text understood from end to end says anything about taxes. */
export function readTaxes(text: string | null): Taxes {
  const plain = (text ?? "").trim().replace(/\s+/g, " ").replace(/\.$/, "");
  if (INCLUDED.test(plain)) return "included";
  const plus = PLUS.exec(plain);
  const amount = plus?.[1];
  // parsePrice allows words around a price, so the amount also has to end in its number: "₦500", "NGN 500".
  const extra = plus && (!amount || (/^(?:\S+ )?\S*\d\S*$/.test(amount) && parsePrice(amount)?.isRange === false));
  return extra || EXCLUDED.test(plain) ? "excluded" : "not_shown";
}
