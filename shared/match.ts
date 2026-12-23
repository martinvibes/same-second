// Whether a screen shows what the round asked for. Where the screen doesn't settle it, the owner is asked.
import { clockOffset } from "./clock";
import { parsePrice } from "./money";
import { mentions, readDate, readGuests, readTaxes, sameName, sameOption, visible, writeDate } from "./screenText";
import type { Entry, Field, RawReading, Seen, Target } from "./types";

export type Question = { field: Field; asked: string; onScreen: string | null };
export type Edits = {
  priceText?: string; currency?: string; offerIndex?: number; option?: string;
  answers?: Partial<Record<Field, boolean>>;
};
type Who = Pick<Entry, "playerId" | "nickname" | "device" | "tzOffsetMin">;
type Offer = RawReading["offers"][number];
type Hotel = Extract<Target, { kind: "hotel" }>;

/** What the screen says about one field: it settles it, or the owner has to. */
type Check =
  | { field: Field; seen: Seen; detail?: string }
  | (Question & { yes: "seen" | "word" });

const settled = (field: Field, seen: "seen" | "mismatch", detail?: string): Check => ({ field, seen, detail });
const ask = (field: Field, asked: string, onScreen: string | null, yes: "seen" | "word"): Check =>
  ({ field, asked, onScreen, yes });
const butRound = (shown: string, wanted: string) => `${shown}, but the round is for ${wanted}`;
const guestCount = (count: number) => `${count} ${count === 1 ? "guest" : "guests"}`;
const bothSides = (a: string | null, b: string | null, between: string) =>
  a || b ? `${a ?? "not shown"}${between}${b ?? "not shown"}` : null;

function checkApp(target: Target, raw: RawReading): Check {
  const shown = visible(raw.appName);
  const names = [shown, ...raw.offers.map(o => o.option)];
  if (names.some(name => name && mentions(name, target.appName)) || (shown && mentions(target.appName, shown))) {
    return settled("app", "seen");
  }
  return shown ? settled("app", "mismatch", butRound(shown, target.appName)) : ask("app", target.appName, null, "word");
}

function checkPlace(target: Target, raw: RawReading): Check {
  if (target.kind === "hotel") {
    const name = visible(raw.hotelName);
    if (name && sameName(name, target.hotelName)) return settled("place", "seen");
    return ask("place", target.hotelName, name, name ? "seen" : "word");
  }
  const from = visible(raw.from);
  const to = visible(raw.to);
  if (from && to && sameName(from, target.pickup) && sameName(to, target.dropoff)) return settled("place", "seen");
  return ask("place", `${target.pickup} → ${target.dropoff}`, bothSides(from, to, " → "), from && to ? "seen" : "word");
}

function checkDates(target: Hotel, raw: RawReading): Check {
  const texts = [visible(raw.checkIn), visible(raw.checkOut)];
  const wanted = [target.checkIn, target.checkOut];
  const results = texts.map((text, i) => {
    const date = text ? readDate(text) : null;
    if (!date) return text ? "unreadable" : "absent";
    const want = readDate(wanted[i])!;
    const same = date.day === want.day && date.month === want.month && (date.year === null || date.year === want.year);
    return same ? "same" : "different";
  });
  const asked = wanted.map(writeDate).join(" to ");
  const onScreen = bothSides(texts[0], texts[1], " to ");
  if (results.includes("different")) return settled("dates", "mismatch", butRound(onScreen!, asked));
  if (results.every(r => r === "same")) return settled("dates", "seen");
  return ask("dates", asked, onScreen, results.includes("absent") ? "word" : "seen");
}

function checkGuests(target: Hotel, raw: RawReading): Check {
  const text = visible(raw.guests);
  const count = text ? readGuests(text) : null;
  const asked = guestCount(target.guests);
  if (count === null) return ask("guests", asked, text, text ? "seen" : "word");
  return count === target.guests
    ? settled("guests", "seen") : settled("guests", "mismatch", butRound(guestCount(count), asked));
}

function checkOption(target: Target, offer: Offer): Check {
  const name = visible(offer.option);
  if (name && sameOption(name, target.option, target.appName)) return settled("option", "seen");
  if (name && target.kind === "ride") return settled("option", "mismatch", butRound(name, target.option));
  return ask("option", target.option, name, name ? "seen" : "word");
}

/** Every field but the currency, which depends on the price the owner settles on. */
function checks(target: Target, raw: RawReading, offer: Offer | null): Check[] {
  return [
    checkApp(target, raw),
    checkPlace(target, raw),
    ...(target.kind === "hotel" ? [checkDates(target, raw), checkGuests(target, raw)] : []),
    ...(offer ? [checkOption(target, offer)] : []),
  ];
}

/** With nothing read off the screen, every field is the owner's word. */
function unread(target: Target, option: string): Check[] {
  const fields: Field[] = target.kind === "hotel" ? ["app", "place", "dates", "guests"] : ["app", "place"];
  if (sameOption(option, target.option, target.appName)) fields.push("option");
  const checked: Check[] = fields.map(field => ({ field, seen: "word" }));
  return fields.includes("option")
    ? checked : [...checked, settled("option", "mismatch", butRound(option, target.option))];
}

/** The reading, if there's a price in it to go on. */
export const usable = (raw: RawReading | null) => (raw?.isPriceScreen && raw.offers.length > 0 ? raw : null);

/** The offer the owner chose, or else the one that can only be the one. */
function choose(target: Target, offers: Offer[], picked?: number): number | null {
  if (picked !== undefined) return offers[picked] ? picked : null;
  const matching = offers.flatMap((o, i) =>
    o.option && sameOption(o.option, target.option, target.appName) ? [i] : []);
  if (matching.length > 0) return matching.length === 1 ? matching[0] : null;
  return offers.length === 1 && (target.kind === "hotel" || !visible(offers[0].option)) ? 0 : null;
}

/** What to show the owner to confirm. Pass `picked` to get the questions for an offer they chose. */
export function draft(target: Target, raw: RawReading | null, picked?: number):
  { priceText: string | null; currency: string | null; offerIndex: number | null; questions: Question[] } {
  const screen = usable(raw);
  if (!screen) return { priceText: null, currency: null, offerIndex: null, questions: [] };
  const offerIndex = choose(target, screen.offers, picked);
  const offer = offerIndex === null ? null : screen.offers[offerIndex];
  const priceText = offer?.priceText ?? null;
  const price = priceText ? parsePrice(priceText) : null;
  const questions = checks(target, screen, offer)
    .flatMap(c => ("asked" in c ? [{ field: c.field, asked: c.asked, onScreen: c.onScreen }] : []));
  if (price?.currency && !price.certain) {
    const asked = price.currency === "JPY" ? "Japanese yen?" : "US dollars?";
    questions.push({ field: "currency", asked, onScreen: priceText });
  }
  return { priceText, currency: price?.currency ?? null, offerIndex, questions };
}

/** Whether this is already for something else than the round asked for, by the screen or by what the owner said or typed. */
export function mismatch(target: Target, raw: RawReading | null, edits: Edits): { detail?: string } | null {
  const screen = usable(raw);
  const chosen = screen && choose(target, screen.offers, edits.offerIndex);
  const typed = visible(edits.option ?? null);
  let known: Check[] = [];
  if (!screen) known = typed ? unread(target, typed) : [];
  else if (chosen !== null) known = checks(target, screen, screen.offers[chosen]);
  const wrong = known.find(c => ("asked" in c ? edits.answers?.[c.field] === false : c.seen === "mismatch"));
  return wrong ? { detail: "detail" in wrong ? wrong.detail : undefined } : null;
}

/** How a reason starts that only the owner could give. */
export const OWNER_SAYS = "The owner says";

const UNANSWERED = { problem: "Please answer every question first." };
const NO_CURRENCY = { problem: "Which currency is this price in?" };

export function buildEntry(target: Target, raw: RawReading | null, edits: Edits, who: Who):
  Entry | { problem: string } {
  const screen = usable(raw);
  const offerIndex = screen ? choose(target, screen.offers, edits.offerIndex) : null;
  const offer = screen && offerIndex !== null ? screen.offers[offerIndex] : null;
  const typedOption = visible(edits.option ?? null);
  const noOption = { problem: target.kind === "ride" ? "Pick the ride type." : "Pick the room." };
  if (screen && !offer) return noOption;

  const screenText = offer?.priceText?.trim() ?? "";
  const text = edits.priceText?.trim() ?? screenText;
  const code = edits.currency?.trim().toUpperCase() || undefined;
  const known = code && Intl.supportedValuesOf("currency").includes(code) ? code : undefined;
  const price = parsePrice(text, known);
  if (!price) {
    return { problem: parsePrice(text) ? "That price and currency don't match." : "That doesn't look like a price." };
  }
  const { amountMinor, currency, isRange } = price;
  if (!currency || (code && !known)) return NO_CURRENCY;

  const seen: Entry["seen"] = {};
  const mismatchDetail: Entry["mismatchDetail"] = {};
  // The currency counts as seen only if the screen itself showed it.
  const shown = screenText ? parsePrice(screenText) : null;
  const agreed = edits.answers?.currency;
  if (shown?.currency === currency && (shown.certain || agreed)) seen.currency = "seen";
  else if (known || price.certain) seen.currency = "word";
  else {
    // A "$" or "¥" can be agreed to only if the screen's own price raised that very question.
    const asked = shown && !shown.certain && shown.currency === currency;
    return asked && agreed === undefined ? UNANSWERED : NO_CURRENCY;
  }

  if (!screen && !typedOption) return noOption; // on the form it's under the price
  for (const check of screen ? checks(target, screen, offer) : unread(target, typedOption!)) {
    const { field } = check;
    if (!("asked" in check)) {
      seen[field] = check.seen;
      if (check.detail) mismatchDetail[field] = check.detail;
      continue;
    }
    const answer = edits.answers?.[field];
    if (answer === undefined) return UNANSWERED;
    seen[field] = answer ? check.yes : "mismatch";
    if (!answer && field === "place") mismatchDetail.place = `${OWNER_SAYS} this is a different place.`;
  }

  const clock = screen?.clock?.trim() ?? "";
  return {
    ...who, amountMinor, isRange, currency, seen, mismatchDetail,
    taxes: readTaxes(screen?.taxes ?? null),
    clock: Number.isNaN(clockOffset(clock, who.tzOffsetMin, 0)) ? null : clock,
    typed: !screen || (edits.priceText !== undefined && text !== screenText),
    labels: (screen?.labels ?? []).map(label => label.trim()).filter(Boolean),
  };
}
