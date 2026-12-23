// Which entries can be compared with each other: one currency, one tax basis, one moment.
import type { Entry, Reason, Verdict } from "./types";

export type Out = Verdict["excluded"][number];
export type Timed = { entry: Entry; offset: number }; // offset is NaN with no readable clock

export const out = (e: Entry, reason: Reason, detail: string): Out => ({ playerId: e.playerId, reason, detail });
export const clockDetail = (e: Entry, from: string) => `The clock on this screen says ${e.clock}, too far from ${from}.`;

/** Said of all the prices together. Every other reason is about one of them. */
export const MIXED = {
  currency: "The prices are in different currencies.",
  basis: "Some prices include taxes and some don't.",
};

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
export function largestGroup(entries: Timed[]): { kept: Timed[]; dropped: Out[] } {
  const groups = group(entries);
  const size = Math.max(0, ...groups.map(g => g.length));
  const biggest = groups.filter(g => g.length === size);
  if (biggest.length > 1) {
    const reason = new Set(biggest.map(g => g[0].entry.currency)).size > 1 ? "currency" : "basis";
    return { kept: [], dropped: entries.map(({ entry }) => out(entry, reason, MIXED[reason])) };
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
export function sameMoment(entries: Timed[]): { kept: Timed[]; dropped: Out[] } {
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
