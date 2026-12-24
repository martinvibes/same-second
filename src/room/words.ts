// The sentences on the price screens. What is true is decided in shared/ and convex/verdict.ts; this only says it.
import { MIXED } from "../../shared/comparable";
import { OWNER_SAYS, type Question } from "../../shared/match";
import { formatPrice } from "../../shared/money";
import { mentions, writeDate } from "../../shared/screenText";
import type { Entry, Field, Target, Verdict } from "../../shared/types";
import { curly } from "../lib/curly";

export type Price = Pick<
  Entry, "playerId" | "nickname" | "device" | "amountMinor" | "isRange" | "currency" | "typed" | "labels" | "clock"
>;
export type Result = { verdict: Verdict; prices: Price[] };
/** For one person with two devices: "your phone" and "your laptop", by whose id they are. */
export type Own = Record<string, string> | null;

export const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

const and = new Intl.ListFormat("en-GB", { type: "conjunction" });
const or = new Intl.ListFormat("en-GB", { type: "disjunction" });

/** "Uber Comfort", but not "Uber UberX". A room needs no app's name. */
export const optionName = ({ kind, option, appName }: Target) =>
  kind === "hotel" || mentions(option, appName) ? option : `${appName} ${option}`;

export const asked = (target: Target) => target.kind === "hotel"
  ? `${optionName(target)} at ${target.hotelName}`
  : `${optionName(target)} from ${target.pickup} to ${target.dropoff}`;

export const lockedIn = (prices: number) => (prices > 0 ? "Every price is locked in." : "Time’s up.");

// The headline

export const lowest = ({ verdict, prices }: Result) => prices.filter(p => verdict.lowIds.includes(p.playerId));

const NAMED = 3; // more than this and the headline names two and counts the rest

function cheapestDevice(low: Price[], meId: string, own: Own): string {
  if (own) return own[low[0]!.playerId]!;
  const mine = low.find(p => p.playerId === meId);
  if (mine) return `your ${mine.device}`;
  const named = low.length > NAMED ? low.slice(0, 2) : low;
  const rest = low.length - named.length;
  if (low.some(p => p.device !== low[0]!.device)) {
    const devices = named.map(p => `${p.nickname}’s ${p.device}`);
    return or.format(rest ? [...devices, `${rest} others`] : devices);
  }
  const owners = named.map(p => `${p.nickname}’s`);
  return rest
    ? `${or.format([...owners, `${rest} other`])} ${low[0]!.device}s`
    : `${or.format(owners)} ${low[0]!.device}`;
}

const comparedPrices = ({ verdict, prices }: Result) => prices.filter(p => verdict.compared.includes(p.playerId));

const comparedPriceOf = (result: Result, meId: string) => comparedPrices(result).find(p => p.playerId === meId);

/** The amount in the second sentence of the headline. */
export function savedMinor(result: Result, meId: string): number {
  const mine = comparedPriceOf(result, meId);
  // Someone in the middle saves less than the whole gap, so they are told their own difference.
  return (mine && mine.amountMinor - lowest(result)[0]!.amountMinor) || result.verdict.gapMinor;
}

function saving(result: Result, meId: string): string {
  const amount = formatPrice(savedMinor(result, meId), result.verdict.currency!);
  // With no price of their own in the comparison, there's nothing we know they save.
  return comparedPriceOf(result, meId) ? `You save ${amount}.` : `It’s ${amount} less than the highest.`;
}

/** One or two sentences, each for a line of its own. */
export function headline(result: Result, meId: string, own: Own = null): string[] {
  const { kind, compared, excluded, absent } = result.verdict;
  if (kind === "different") {
    return [`Book on ${cheapestDevice(lowest(result), meId, own)}.`, saving(result, meId)];
  }
  if (kind === "cant_compare") return ["We can’t compare these."];
  if (kind === "not_enough") return ["Not enough prices to compare."];
  const everyone = excluded.length + absent.length === 0;
  return [everyone ? "Everyone got the same price." : `The ${compared.length} prices we compared are the same.`];
}

// On a card

export function difference(price: Price, result: Result): string | null {
  const { kind, compared, lowIds, currency } = result.verdict;
  if (compared.length === 0) return null;
  if (!compared.includes(price.playerId)) return "not compared";
  if (kind === "same" || lowIds.includes(price.playerId)) return null;
  const low = lowest(result)[0]!.amountMinor;
  const more = price.amountMinor - low;
  const percent = Math.round((more / low) * 100);
  return `${formatPrice(more, currency!)} more, ${percent < 1 ? "under 1" : percent}%`;
}

const LABEL_FITS = 20; // letters, in the last line of a card

/** The last line of a card: what is worth knowing about where the price came from. */
export function aside({ typed, isRange, labels, device }: Price): string {
  if (typed) return "typed by hand";
  if (isRange) return "start of a range";
  return labels[0] && labels[0].length <= LABEL_FITS ? labels[0] : device;
}

/** What the screen said beside the price that isn't on the card. */
export const labelsLeft = (price: Price) => price.labels.filter(label => label !== aside(price));

// Below the cards

export type Compared = { same: string; detail: string; sure: boolean };

export function checks(target: Target, result: Result): Compared[] {
  const { onTheirWord, currency, basisUnknown } = result.verdict;
  const onWord = (field: Field) => onTheirWord.includes(field);
  const row = (field: Field, what: string, detail: string): Compared =>
    ({ same: onWord(field) ? `Same ${what}, on their word` : `Same ${what}`, detail, sure: !onWord(field) });
  const things = target.kind === "ride" ? [
    row("place", "route", `${target.pickup} to ${target.dropoff}`),
    row("option", "ride type", target.option),
  ] : [
    row("place", "hotel", target.hotelName),
    row("dates", "dates", `${writeDate(target.checkIn)} to ${writeDate(target.checkOut)}`),
    row("guests", "guests", `${target.guests} ${target.guests === 1 ? "guest" : "guests"}`),
    row("option", "room", target.option),
  ];
  // Nobody doubts these two unless a screen didn't show them.
  if (onWord("app")) things.unshift(row("app", "app", target.appName));
  if (onWord("currency")) things.push(row("currency", "currency", currency!));
  const compared = comparedPrices(result);
  const allTyped = things.every(({ sure }) => !sure) && compared.every(p => p.typed);
  const typed = `${compared.length === 2 ? "Both" : `All ${compared.length}`} prices were typed, so we took your word for the rest.`;
  return [
    ...(allTyped ? [{ same: typed, detail: "", sure: false }] : things),
    sameMoment(result),
    ...(basisUnknown
      ? [{ same: "Taxes may differ", detail: "Not every screen says if they’re included.", sure: false }] : []),
  ];
}

/** Only sure when every price compared came with a clock. One that can't be read was never kept. */
function sameMoment(result: Result): Compared {
  const same = "Same moment";
  const { clockRange } = result.verdict;
  if (!clockRange) return { same, sure: false, detail: "No clocks to read, so we went by when the prices arrived." };
  const clocks = [...new Set(clockRange)].join(" to ");
  if (comparedPrices(result).every(p => p.clock)) return { same, sure: true, detail: `The clocks say ${clocks}.` };
  return { same, sure: false, detail: `Clocks we could read: ${clocks}. For the rest, we went by when the price arrived.` };
}

const WHY = {
  missing: "didn’t send a price", late: "sent a screenshot too late",
  unreadable: "sent a screenshot we couldn’t read", unconfirmed: "didn’t confirm in time",
};

function byReason(people: { playerId: string; why: string }[]): [string, string[]][] {
  const reasons = new Map<string, string[]>();
  for (const { playerId, why } of people) reasons.set(why, [...(reasons.get(why) ?? []), playerId]);
  return [...reasons];
}

/** One line for each reason somebody isn't in the comparison. */
export function leftOut({ verdict, prices }: Result, meId: string, own: Own = null): string[] {
  const everyone = [...prices, ...verdict.absent];
  const name = (id: string) => own?.[id] ?? everyone.find(p => p.playerId === id)?.nickname ?? "Someone";
  const names = (ids: string[]) => {
    const others = ids.filter(id => own || id !== meId).map(name);
    return and.format(others.length < ids.length ? ["You", ...others] : others);
  };
  const excluded = byReason(verdict.excluded.map(e => ({ ...e, why: e.detail }))).map(([detail, ids]) => {
    const why = curly(/[.!?]$/.test(detail) ? detail : `${detail}.`);
    if (why.startsWith(OWNER_SAYS)) return why.replace(OWNER_SAYS, `${own ? "You" : names(ids)} said`);
    if (Object.values(MIXED).includes(detail)) return why; // about them all, so no names
    // Any other reason speaks of one price, so it's said of one person: whoever is looking, if it's theirs too.
    const first = ids.includes(meId) ? meId : ids[0]!;
    const rest = ids.filter(id => id !== first);
    return `${first === meId && !own ? "Yours" : name(first)}: ${why}${rest.length > 0 ? ` Same for ${names(rest)}.` : ""}`;
  });
  const absent = byReason(verdict.absent.map(a => ({ ...a, why: WHY[a.why] })));
  const lines = [...excluded, ...absent.map(([why, ids]) => `${names(ids)} ${why}.`)];
  return own ? lines.map(capital) : lines;
}

/** `booker` is a name, "you", or null when anyone could book. */
export function splitWords(riders: number, each: string, rest: string, booker: string | null): string[] {
  const others = riders === 2 ? "the other person sends" : "each person sends";
  const sends = `${riders} riders, so ${others} ${booker ?? "whoever books"} ${each}.`;
  if (each === rest) return [sends];
  return [sends, `${booker === "you" ? "You pay" : `${booker ?? "Whoever books"} pays`} the rest, ${rest}.`];
}

const PAST = { same: "same price", cant_compare: "couldn’t compare", not_enough: "not enough prices" };

export const pastRound = ({ number, kind, gapPct }: Pick<Verdict, "kind" | "gapPct"> & { number: number }) =>
  `Round ${number}: ${kind === "different" ? `${gapPct || "under 0.1"}% apart` : PAST[kind]}`;

/** Who came after the round had started. */
export const arrivals = (names: string[]) =>
  names.length > 0 ? `${and.format(names)} ${names.length === 1 ? "is" : "are"} in the next round.` : null;

export const waitingFor = (host: string | undefined) => `Waiting for ${host ?? "the host"} to run it again.`;

/** For sending to others, so it holds no names and no addresses, and says no more than the screens showed. */
export function shareText(target: Target, result: Result, goAt: number): string {
  const { kind, currency, onTheirWord } = result.verdict;
  const amounts = comparedPrices(result).map(p => p.amountMinor);
  const shown = [...new Set(amounts)].toSorted((a, b) => a - b).map(amount => formatPrice(amount, currency!));
  const got = kind === "same"
    ? `${shown[0]} for ${amounts.length === 2 ? "both" : `all ${amounts.length}`}` : and.format(shown);
  const when = new Date(goAt).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
  const shownSame = onTheirWord.every(field => field === "currency");
  const what = shownSame ? `Same ${target.kind === "ride" ? "ride" : "room"}` : "Our prices";
  return `${what} on ${target.appName}: ${got}. ${when}.`;
}

// Questions about someone's own screen

export function questionWords({ field, asked, onScreen }: Question, target: Target): { ask: string; compare: string[] } {
  const read = (text: string) => text.replace(" → ", " to ").replace("not shown", "(not shown)");
  const wanted = `Asked for: ${read(asked)}`;
  const screen = onScreen ? `Your screen: ${read(onScreen)}` : "Your screen doesn’t show it.";
  switch (field) {
    case "place": return { ask: `Is it the same ${target.kind === "ride" ? "trip" : "hotel"}?`, compare: [wanted, screen] };
    case "dates": return { ask: "Are the dates the same?", compare: [wanted, screen] };
    case "guests": return { ask: `Is it for ${asked}?`, compare: [screen] };
    case "currency": return { ask: `Is it in ${asked}`, compare: ["Other currencies use that sign too."] };
    case "option": if (target.kind === "hotel") return { ask: "Is it the same room?", compare: [wanted, screen] };
  }
  return { ask: `Is this ${asked}?`, compare: [screen] };
}

/** Said before they lock in a price that will be left out whatever the others send. */
export function wontCompare(wrong: { detail?: string } | null, isRange = false): string | null {
  const start = "This won’t be compared";
  if (wrong) return wrong.detail ? `${start}: ${curly(wrong.detail)}.` : `${start}, because it isn’t what the round asked for.`;
  return isRange ? `${start}, because it’s a price range.` : null;
}
