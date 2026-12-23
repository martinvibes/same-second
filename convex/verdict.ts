// The verdict: plain rules over what each screen showed. No database, no AI.
import { clockOffset } from "../shared/clock";
import { clockDetail, largestGroup, out, sameMoment, type Out, type Timed } from "../shared/comparable";
import { priceSpread } from "../shared/money";
import type { Absent, Entry, Field, Verdict } from "../shared/types";

const FIELDS: Field[] = ["app", "place", "dates", "guests", "option", "currency"];

const MISMATCH: Record<Field, string> = {
  app: "This is a different app.",
  place: "This is a different place.",
  dates: "These are different dates.",
  guests: "This is for a different number of guests.",
  option: "This is a different option.",
  currency: "This is a different currency.",
};

/** Why an entry can't be compared with anything, if it can't. */
function fault({ entry, offset }: Timed): Out | null {
  const field = FIELDS.find(f => entry.seen[f] === "mismatch");
  if (field) return out(entry, field, entry.mismatchDetail[field] ?? MISMATCH[field]);
  if (entry.isRange) return out(entry, "range", "This is a price range, not one price.");
  // A phone clock may be a minute out; NaN passes.
  if (offset < -1 || offset > 3) return out(entry, "moment", clockDetail(entry, "the start"));
  return null;
}

function compare(kept: Timed[]) {
  const entries = kept.map(t => t.entry);
  const { distinct, low, high, gapPct } = priceSpread(entries.map(e => e.amountMinor));
  const ids = (amount: number) => entries.filter(e => e.amountMinor === amount).map(e => e.playerId);
  const onTheirWord = FIELDS.filter(f => entries.some(e => e.seen[f] === "word"));
  const clocks = kept.filter(t => !Number.isNaN(t.offset))
    .toSorted((a, b) => a.offset - b.offset).map(t => t.entry.clock!);
  return {
    kind: distinct === 1 ? "same" as const : "different" as const,
    compared: entries.map(e => e.playerId),
    lowIds: ids(low),
    highIds: ids(high),
    currency: entries[0].currency,
    gapMinor: high - low,
    gapPct,
    onTheirWord,
    basisUnknown: entries.some(e => e.taxes === "not_shown"),
    clockRange: clocks.length > 0 ? [clocks[0], clocks[clocks.length - 1]] as [string, string] : null,
    // A price with taxes beside one that doesn't say may differ by nothing but the tax.
    publishable: onTheirWord.length === 0 && !entries.some(e => e.typed) && new Set(entries.map(e => e.taxes)).size === 1,
  };
}

export function judge(entries: Entry[], absent: Absent[], goAt: number): Verdict {
  const timed = entries.map(entry => ({
    entry, offset: entry.clock === null ? NaN : clockOffset(entry.clock, entry.tzOffsetMin, goAt),
  }));
  const faults = timed.map(fault);
  const grouped = largestGroup(timed.filter((_, i) => !faults[i]));
  const moment = sameMoment(grouped.kept);
  const dropped = [...faults.filter(f => f !== null), ...grouped.dropped, ...moment.dropped];
  // In the order the entries came in.
  const excluded = entries.flatMap(e => dropped.filter(d => d.playerId === e.playerId));

  if (moment.kept.length >= 2) return { ...compare(moment.kept), excluded, absent };
  return {
    kind: excluded.length > 0 ? "cant_compare" : "not_enough",
    compared: [], excluded, absent, lowIds: [], highIds: [], currency: null, gapMinor: 0, gapPct: 0,
    onTheirWord: [], basisUnknown: false, clockRange: null, publishable: false,
  };
}

/** Names who most often had the highest price, once 3 rounds could be compared. */
export function pattern(rounds: Verdict[], names: Record<string, string>): string | null {
  const counted = rounds.filter(r => r.kind === "different" || r.kind === "same");
  if (counted.length < 3) return null;
  const times = new Map<string, number>();
  // In a "same" round nobody had the highest price.
  for (const round of counted.filter(r => r.kind === "different")) {
    for (const id of round.highIds) times.set(id, (times.get(id) ?? 0) + 1);
  }
  const most = Math.max(0, ...times.values());
  const [leader, another] = [...times.keys()].filter(id => times.get(id) === most);
  if (leader === undefined || another !== undefined || !Object.hasOwn(names, leader)) return null;
  return `${names[leader]} had the highest price in ${most} of ${counted.length} rounds`;
}
