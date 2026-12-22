// The verdict: plain rules over what each screen showed. No database, no AI.
import { clockOffset } from "../shared/clock";
import { priceSpread } from "../shared/money";
import type { Absent, Entry, Field, Reason, Verdict } from "../shared/types";

const FIELDS: Field[] = ["app", "place", "dates", "guests", "option", "currency"];

const MISMATCH: Record<Field, string> = {
  app: "This is a different app.",
  place: "This is a different place.",
  dates: "These are different dates.",
  guests: "This is for a different number of guests.",
  option: "This is a different option.",
  currency: "This is a different currency.",
};

type Out = Verdict["excluded"][number];
type Timed = { entry: Entry; offset: number }; // offset is NaN with no readable clock

const out = (e: Entry, reason: Reason, detail: string): Out => ({ playerId: e.playerId, reason, detail });
const clockDetail = (e: Entry, from: string) => `The clock on this screen says ${e.clock}, too far from ${from}.`;

/** Why an entry can't be compared with anything, if it can't. */
function fault({ entry, offset }: Timed): Out | null {
  const field = FIELDS.find(f => entry.seen[f] === "mismatch");
  if (field) return out(entry, field, entry.mismatchDetail[field] ?? MISMATCH[field]);
  if (entry.isRange) return out(entry, "range", "This is a price range, not one price.");
  // A phone clock may be a minute out; NaN passes.
  if (offset < -1 || offset > 3) return out(entry, "moment", clockDetail(entry, "the start"));
  return null;
}

/** Groups by currency and tax basis. Unknown taxes join the bigger group of their currency. */
function group(entries: Timed[]): Timed[][] {
  return [...new Set(entries.map(t => t.entry.currency))].flatMap(currency => {
    const same = entries.filter(t => t.entry.currency === currency);
    const [included, excluded, unknown] = (["included", "excluded", "not_shown"] as const)
      .map(taxes => same.filter(t => t.entry.taxes === taxes));
    if (included.length + excluded.length === 0) return [unknown];
    if (included.length === excluded.length) return [included, excluded];
    const [big, small] = included.length > excluded.length ? [included, excluded] : [excluded, included];
    return [same.filter(t => big.includes(t) || unknown.includes(t)), small].filter(g => g.length > 0);
  });
}

function leftOut(entry: Entry, winner: Entry): Out {
  if (entry.currency !== winner.currency) {
    return out(entry, "currency", `This price is in ${entry.currency}, the others are in ${winner.currency}.`);
  }
  return out(entry, "basis", entry.taxes === "excluded"
    ? "This price leaves out taxes, the others include them."
    : "This price includes taxes, the others don't.");
}

/** Keeps the biggest group. A tie for biggest means nothing can be compared. */
function largestGroup(entries: Timed[]): { kept: Timed[]; dropped: Out[] } {
  const groups = group(entries);
  const size = Math.max(0, ...groups.map(g => g.length));
  const biggest = groups.filter(g => g.length === size);
  if (biggest.length > 1) {
    const byCurrency = new Set(biggest.map(g => g[0].entry.currency)).size > 1;
    const dropped = entries.map(({ entry }) => byCurrency
      ? out(entry, "currency", "The prices are in different currencies.")
      : out(entry, "basis", "Some prices include taxes and some don't."));
    return { kept: [], dropped };
  }
  const kept = biggest[0] ?? [];
  return { kept, dropped: entries.filter(t => !kept.includes(t)).map(t => leftOut(t.entry, kept[0].entry)) };
}

function median(values: number[]): number {
  const sorted = values.toSorted((a, b) => a - b);
  const middle = (sorted.length - 1) / 2;
  return (sorted[Math.floor(middle)] + sorted[Math.ceil(middle)]) / 2;
}

/** Drops the clock furthest from the median until all are within 2 minutes. */
function sameMoment(entries: Timed[]): { kept: Timed[]; dropped: Out[] } {
  let kept = entries;
  const dropped: Out[] = [];
  for (;;) {
    const clocked = kept.filter(t => !Number.isNaN(t.offset));
    const offsets = clocked.map(t => t.offset);
    if (offsets.length === 0 || Math.max(...offsets) - Math.min(...offsets) <= 2) return { kept, dropped };
    const middle = median(offsets);
    const distance = (t: Timed) => Math.abs(t.offset - middle);
    // ">=" picks the later entry on a tie.
    const furthest = clocked.reduce((far, t) => (distance(t) >= distance(far) ? t : far));
    kept = kept.filter(t => t !== furthest);
    dropped.push(out(furthest.entry, "moment", clockDetail(furthest.entry, "the others")));
  }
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
    publishable: onTheirWord.length === 0 && !entries.some(e => e.typed),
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
