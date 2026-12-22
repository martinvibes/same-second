// Prices as plain code. When a text could mean two things, the answer is null.

const SYMBOLS: Record<string, string> = {
  "US$": "USD", "CA$": "CAD", "A$": "AUD", "NZ$": "NZD", "HK$": "HKD", "R$": "BRL", "GH₵": "GHS",
  KSh: "KES", "₦": "NGN", "€": "EUR", "£": "GBP", "₹": "INR", $: "USD", "¥": "JPY",
  "MX$": "MXN", "C$": "CAD", "S$": "SGD", "NT$": "TWD", "CN¥": "CNY", "JP¥": "JPY", "zł": "PLN",
  "₺": "TRY", "₫": "VND", "฿": "THB", "₱": "PHP", "₩": "KRW", "₪": "ILS", "₴": "UAH", R: "ZAR",
};
const AMBIGUOUS = ["$", "¥"]; // used by more than one currency
const CODES = new Set(Intl.supportedValuesOf("currency"));

// Longest first, so "R$" wins over "R" and "CN¥" over "¥". "R" is added separately below.
const symbols = Object.keys(SYMBOLS).filter(s => s !== "R").sort((a, b) => b.length - a.length)
  .map(s => s.replaceAll("$", "\\$")).join("|");
const MARK = `${symbols}|(?<![A-Za-z])(?:${[...CODES].join("|")})(?![A-Za-z])`;
// "R" counts only when it stands alone before a number.
const PREFIX = String.raw`${MARK}|(?<![\p{L}\p{N}])R(?=\s*\d)`;
// A space only separates thousands when exactly 3 digits follow it.
const NUMBER = String.raw`\d+(?:[.,'’]\d+|[ \u00a0\u202f]\d{3}(?!\d))*`;
// A mark after a number is not taken if another number follows it.
const TOKEN = new RegExp(String.raw`(?:(${PREFIX})\s*)?(${NUMBER})(?:\s*(${MARK})(?!\s*\d))?`, "gu");

type Token = { number: string; marks: string[]; start: number; end: number };
type Found = { first: Token; second?: Token };

function tokenize(text: string): Token[] {
  return [...text.matchAll(TOKEN)].map(m => ({
    number: m[2], marks: [m[1], m[3]].filter(Boolean), start: m.index, end: m.index + m[0].length,
  }));
}

function joinRanges(text: string, tokens: Token[]): Found[] {
  const found: Found[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const first = tokens[i];
    const next = tokens[i + 1];
    const isRange = next && /^\s*[-–]\s*$/.test(text.slice(first.end, next.start))
      && first.marks.length + next.marks.length > 0;
    found.push({ first, second: isRange ? next : undefined });
    if (isRange) i++;
  }
  return found;
}

/** A minus sign, an unknown currency prefix, a multiplier and the like change what the number means. */
function isSpoiled(text: string, start: number, end: number): boolean {
  const before = text.slice(0, start);
  const after = text.slice(end);
  const startsWithDigit = /\d/.test(text[start]);
  return /(?:^\s*[-–]\s*|[-–]|−\s*)$/.test(before)
    || (!startsWithDigit && /\p{L}$/u.test(before))
    || (startsWithDigit && /(?:[.,]|\d\s)$/.test(before))
    || /^(?:%|:\d|(?:k|m|b|bn)(?![a-z]))/i.test(after);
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

function decimalsOf(currency: string): number {
  return new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;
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

export function parsePrice(text: string): { amountMinor: number; currency: string | null; certain: boolean; isRange: boolean } | null {
  const found = joinRanges(text, tokenize(text));
  const priced = found.filter(f => f.first.marks.length > 0 || f.second);

  if (priced.length === 0) {
    // A typed price: the whole text is one number, with no currency.
    if (found.length !== 1 || found[0].first.number !== text.trim()) return null;
    const amountMinor = toMinor(found[0].first.number, 2);
    return amountMinor === null ? null : { amountMinor, currency: null, certain: false, isRange: false };
  }

  // Another grouped number is probably a second price.
  const looksLikeMoney = (f: Found) => /[.,'’ \u00a0\u202f]\d{3}/.test(f.first.number);
  if (priced.length > 1 || found.some(f => f !== priced[0] && looksLikeMoney(f))) return null;

  const { first, second } = priced[0];
  const money = resolveCurrency([...first.marks, ...(second?.marks ?? [])]);
  if (!money || isSpoiled(text, first.start, (second ?? first).end)) return null;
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
