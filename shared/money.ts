// Prices as plain code. When a text could mean two things, the answer is null.

const SYMBOLS: Record<string, string> = {
  "US$": "USD", "CA$": "CAD", "A$": "AUD", "NZ$": "NZD", "HK$": "HKD", "R$": "BRL", "GH₵": "GHS",
  KSh: "KES", "₦": "NGN", "€": "EUR", "£": "GBP", "₹": "INR", $: "USD", "¥": "JPY",
  "MX$": "MXN", "C$": "CAD", "S$": "SGD", "NT$": "TWD", "CN¥": "CNY", "JP¥": "JPY", "zł": "PLN",
  "₺": "TRY", "₫": "VND", "฿": "THB", "₱": "PHP", "₩": "KRW", "₪": "ILS", "₴": "UAH", R: "ZAR",
};
const AMBIGUOUS = ["$", "¥"]; // used by more than one currency
// Codes that are also English words. They count only when the whole text is marks and the price.
const WORD_CODES = ["ALL", "TOP", "TRY", "CUP", "COP", "MOP", "GEL", "PEN", "SOS"];
const CODES = Intl.supportedValuesOf("currency").join("|");

// Longest first, so "R$" wins over "R" and "CN¥" over "¥". "R" is added separately below.
const symbols = Object.keys(SYMBOLS).filter(s => s !== "R").sort((a, b) => b.length - a.length)
  .map(s => s.replaceAll("$", "\\$")).join("|");
const MARK = `${symbols}|(?<![A-Za-z])(?:${CODES})(?![A-Za-z])`;
// "R" counts only when it stands alone before a number.
const PREFIX = String.raw`${MARK}|(?<![\p{L}\p{N}])R(?=\s*\d)`;
// A space only separates thousands when exactly 3 digits follow it.
const NUMBER = String.raw`\d+(?:[.,'’]\d+|[ \u00a0\u202f]\d{3}(?!\d))*`;
// Several marks may sit on either side, as in "COP $12".
const TOKEN = new RegExp(String.raw`((?:(?:${PREFIX})\s*)*)(${NUMBER})((?:\s*(?:${MARK}))*)`, "gu");
const EACH_MARK = new RegExp(`${MARK}|R`, "g");
// A code beside the price with only punctuation between, as in "$12 (CAD)".
const CODE_BEFORE = new RegExp(String.raw`(?<![A-Za-z])(?:${CODES})[^\p{L}\p{N}]*$`, "u");
const CODE_AFTER = new RegExp(String.raw`^[^\p{L}\p{N}]*(?:${CODES})(?![A-Za-z])`, "u");

type Token = { number: string; marks: string[]; suffixed: boolean; start: number; end: number };

function tokenize(text: string): Token[] {
  return [...text.matchAll(TOKEN)].map(m => ({
    number: m[2], marks: `${m[1]} ${m[3]}`.match(EACH_MARK) ?? [], suffixed: m[3] !== "",
    start: m.index, end: m.index + m[0].length,
  }));
}

const MULTIPLIER = /^\s*(?:k|m|b|bn|thousand|million|billion|lakh|crore)(?!\p{L})/iu;

/** Whether anything around the price could change what it means. */
function isSpoiled(text: string, start: number, last: Token): boolean {
  const before = text.slice(0, start);
  const after = text.slice(last.end);
  return /\p{N}/u.test(before + after)
    // A minus sign, or a letter stuck to the price: an unknown currency prefix or a unit.
    || /(?:^\s*[-–]\s*|[-–]|−\s*|\p{L})$/u.test(before)
    || (!last.suffixed && /^\p{L}/u.test(after))
    || (/\d/.test(text[start]) && /[.,]$/.test(before))
    || after.startsWith("%")
    || CODE_BEFORE.test(before) || CODE_AFTER.test(after)
    // A letter O typed or read where a zero belongs.
    || /^[\s.,'’·]*o+(?!\p{L})/iu.test(after)
    || (/\d/.test(text[start]) && /(?<!\p{L})o+[\s.,'’·]*$/iu.test(before))
    || MULTIPLIER.test(after);
}

function symbolFits(symbol: string, currency: string): boolean {
  const format = new Intl.NumberFormat("en", { style: "currency", currency, currencyDisplay: "narrowSymbol" });
  return format.formatToParts(1).some(p => p.type === "currency" && p.value === symbol);
}

function resolveCurrency(marks: string[]): { currency: string; certain: boolean } | null {
  const named = new Set(marks.filter(m => !AMBIGUOUS.includes(m)).map(m => SYMBOLS[m] ?? m));
  const vague = [...new Set(marks.filter(m => AMBIGUOUS.includes(m)))];
  if (named.size > 1) return null;
  const [currency] = named;
  if (currency) return vague.every(s => symbolFits(s, currency)) ? { currency, certain: true } : null;
  return vague.length === 1 ? { currency: SYMBOLS[vague[0]], certain: false } : null;
}

// ISO 4217. Not asked of Intl: engines disagree, and a stored amount must mean the same on every device.
const NO_DECIMALS = "BIF CLP DJF GNF ISK JPY KMF KRW PYG RWF UGX UYI VND VUV XAF XOF XPF".split(" ");
const THREE_DECIMALS = "BHD IQD JOD KWD LYD OMR TND".split(" ");

function decimalsOf(currency: string): number {
  if (NO_DECIMALS.includes(currency)) return 0;
  return THREE_DECIMALS.includes(currency) ? 3 : 2;
}

const isThousands = (groups: string[]) =>
  /^[1-9]\d{0,2}$/.test(groups[0]) && groups.slice(1).every(g => g.length === 3);

/** 1,23,456: a first group of 1 or 2 digits, then groups of 2, then a last group of 3. */
const isIndian = (groups: string[]) =>
  /^[1-9]\d?$/.test(groups[0]) && groups.slice(1, -1).every(g => g.length === 2) && groups.at(-1)?.length === 3;

function toMinor(number: string, places: number): number | null {
  const parts = number.split(/([.,'’ \u00a0\u202f])/);
  const groups = parts.filter((_, i) => i % 2 === 0);
  const separators = parts.filter((_, i) => i % 2 === 1);
  const last = separators.at(-1);
  const tail = groups[groups.length - 1];
  let decimals = "";
  let decimalMark = "";
  if ((last === "." || last === ",") && (tail.length === 2 || (tail.length === 3 && places === 3 && last === "."))) {
    decimals = tail;
    decimalMark = last;
    groups.pop();
    separators.pop();
  }
  if (separators.length > 0) {
    const oneMark = separators.every(s => s === separators[0] && s !== decimalMark);
    if (!oneMark || !(isThousands(groups) || (separators[0] === "," && isIndian(groups)))) return null;
  }
  if (decimals.length > places) return null;
  const minor = Number(groups.join("")) * 10 ** places + Number(decimals.padEnd(places, "0"));
  return Number.isSafeInteger(minor) && minor > 0 ? minor : null;
}

type Price = { amountMinor: number; currency: string | null; certain: boolean; isRange: boolean };

/**
 * Reads a text that holds exactly one price or one range. Any other number in it means null.
 * With a `known` currency code, the text is read in that currency, and null means they don't fit.
 */
export function parsePrice(text: string, known?: string): Price | null {
  if (known && !Intl.supportedValuesOf("currency").includes(known)) return null;
  const tokens = tokenize(text);
  const [first, second] = tokens;
  // Two numbers are only allowed as the two ends of a range.
  if (!first || tokens.length > 2 || (second && !/^\s*[-–]\s*$/.test(text.slice(first.end, second.start)))) return null;
  const marks = tokens.flatMap(t => t.marks);
  // With no currency mark, the whole text has to be one number.
  if (marks.length === 0 && first.number !== text.trim()) return null;

  if (marks.length === 0 && !known) {
    const amountMinor = toMinor(first.number, 2);
    return amountMinor === null ? null : { amountMinor, currency: null, certain: false, isRange: false };
  }

  const last = second ?? first;
  const onlyPrice = text.slice(first.start, last.end).trim() === text.trim();
  if (!onlyPrice && marks.some(m => WORD_CODES.includes(m))) return null;
  const money = resolveCurrency(known ? [...marks, known] : marks);
  if (!money || isSpoiled(text, first.start, last)) return null;
  const places = decimalsOf(money.currency);
  const low = toMinor(first.number, places);
  const high = second ? toMinor(second.number, places) : null;
  if (low === null || (second && (high === null || high <= low))) return null;
  return { amountMinor: low, ...money, isRange: Boolean(second) };
}

export function formatPrice(amountMinor: number, currency: string): string {
  const places = decimalsOf(currency);
  const amount = amountMinor / 10 ** places;
  const shown = Number.isInteger(amount) ? 0 : places;
  return new Intl.NumberFormat("en-NG", {
    style: "currency", currency, minimumFractionDigits: shown, maximumFractionDigits: shown,
    // en-NG writes yen as "JP¥".
    currencyDisplay: currency === "JPY" ? "narrowSymbol" : "symbol",
  }).format(amount);
}

export function priceSpread(amounts: number[]): { distinct: number; low: number; high: number; gapPct: number } {
  const low = Math.min(...amounts);
  const high = Math.max(...amounts);
  return { distinct: new Set(amounts).size, low, high, gapPct: Math.round(((high - low) / low) * 1000) / 10 };
}

/** Shares round up to a whole unit (or a cent, if the fare has cents); the booker pays the rest. */
export function splitFare(totalMinor: number, people: number, currency: string): { eachMinor: number; bookerMinor: number } | null {
  if (!Number.isSafeInteger(totalMinor) || totalMinor <= 0) return null;
  if (!Number.isInteger(people) || people < 2 || people > 8) return null;
  const unit = 10 ** decimalsOf(currency);
  const step = totalMinor % unit === 0 ? unit : 1;
  const eachMinor = Math.ceil(totalMinor / people / step) * step;
  const bookerMinor = totalMinor - eachMinor * (people - 1);
  return bookerMinor < 0 ? null : { eachMinor, bookerMinor };
}
