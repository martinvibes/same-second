// How one reading compares with its label. Plain code, no files and no network.
import { draft } from "../shared/match";
import { parsePrice } from "../shared/money";
import type { RawReading, Target } from "../shared/types";

export type Label = {
  file: string; app: string; priceText: string | null; option: string | null;
  clock: string | null; currency: string | null; otherPrices: string[];
};
export type Outcome = "exact" | "wrong" | "couldn't read" | "invented";
// "service" means the model was never tried, so it isn't one of the outcomes.
export type Result = {
  outcome: Outcome | "service"; clockRight: boolean | null; costUsd: number; seconds: number; status: number | null;
};

export const MEDIA_TYPES: Record<string, string> = {
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp",
};
export const mediaType = (file: string) => MEDIA_TYPES[file.split(".").at(-1)!.toLowerCase()];

const USAGE = "Usage: node scripts/reader-accuracy.ts --model <id> [--limit n]";

export function parseArgs(argv: string[]): { model: string; limit: number } | { problem: string } {
  let model = "";
  let limit = Infinity;
  for (let i = 0; i < argv.length; i += 2) {
    const [name, value] = [argv[i], argv[i + 1]];
    if (name === "--model" && value && !value.startsWith("--")) model = value;
    else if (name === "--limit" && /^[1-9]\d*$/.test(value ?? "")) limit = Number(value);
    else return { problem: USAGE };
  }
  return model ? { model, limit } : { problem: USAGE };
}

const textOrNull = (value: unknown) => value === null || typeof value === "string";

function isLabel(value: unknown): value is Label {
  const l = (value ?? {}) as Label;
  if (typeof l.file !== "string" || typeof l.app !== "string" || !mediaType(l.file)) return false;
  if (![l.priceText, l.option, l.clock, l.currency].every(textOrNull)) return false;
  if (!Array.isArray(l.otherPrices) || !l.otherPrices.every(p => typeof p === "string")) return false;
  // A price has to be readable in the currency given for it.
  return l.priceText === null || (l.currency !== null && parsePrice(l.priceText, l.currency) !== null);
}

export function readLabels(json: string): Label[] | { problem: string } {
  let list: unknown;
  try {
    list = JSON.parse(json);
  } catch {
    list = null;
  }
  if (!Array.isArray(list)) return { problem: "labels.json isn't a list of labels." };
  const bad = list.findIndex(item => !isLabel(item));
  return bad < 0 ? list as Label[] : { problem: `Label ${bad + 1} in labels.json is incomplete or doesn't add up.` };
}

type Match = "same" | "no currency" | "other";

/** Compares a price the model copied with a price that is on the screen. */
function compare(copied: string, truth: string, currency: string | null): Match {
  const read = parsePrice(copied);
  const real = (currency ? parsePrice(truth, currency) : null) ?? parsePrice(truth);
  if (!read || !real || read.isRange !== real.isRange) return "other";
  // Read again in the real currency: decimals depend on it, and a "$" or "¥" has to fit it.
  const refit = real.currency ? parsePrice(copied, real.currency) : read;
  if (refit?.amountMinor !== real.amountMinor) return "other";
  if (read.certain) return read.currency === real.currency ? "same" : "other";
  if (read.currency) return "same";
  // A bare number is right only if the screen's price is bare too.
  return parsePrice(truth)?.currency ? "no currency" : "same";
}

// The reading is matched like a round's screenshot, so a round is made up from the label.
function targetOf(label: Label): Target {
  const shared = { appName: label.app, option: label.option ?? "" };
  return /booking/i.test(label.app)
    ? { ...shared, kind: "hotel", app: "booking", url: "", hotelName: "", checkIn: "2000-01-01",
        checkOut: "2000-01-02", guests: 1 }
    : { ...shared, kind: "ride", app: "other", pickup: "", dropoff: "" };
}

function outcomeOf(label: Label, raw: RawReading | null): Outcome {
  if (!raw) return "couldn't read";
  const offers = raw.isPriceScreen ? raw.offers : [];
  if (label.priceText === null) {
    if (offers.some(o => o.priceText !== null)) return "invented";
    return offers.length === 0 ? "exact" : "couldn't read";
  }
  const truths = [label.priceText, ...label.otherPrices];
  const onScreen = (copied: string) => truths.some(t => compare(copied, t, label.currency) !== "other");
  // A made-up price counts even on an offer that isn't the labelled one.
  if (offers.some(o => o.priceText !== null && parsePrice(o.priceText) && !onScreen(o.priceText))) {
    return "invented";
  }
  const picked = draft(targetOf(label), raw).priceText;
  if (picked === null || !parsePrice(picked)) return "couldn't read";
  const match = compare(picked, label.priceText, label.currency);
  if (match === "same") return "exact";
  if (match === "no currency") return "couldn't read";
  return onScreen(picked) ? "wrong" : "invented";
}

export function score(label: Label, raw: RawReading | null): { outcome: Outcome; clockRight: boolean | null } {
  const clockRight = label.clock === null ? null : raw?.clock?.trim() === label.clock.trim();
  return { outcome: outcomeOf(label, raw), clockRight };
}

export function summary(results: Result[]): string[] {
  const scored = results.filter(r => r.outcome !== "service");
  const failed = results.filter(r => r.outcome === "service");
  const count = (outcome: Outcome) => `${outcome} ${scored.filter(r => r.outcome === outcome).length}`;
  const clocks = scored.filter(r => r.clockRight !== null);
  const times = scored.map(r => r.seconds).toSorted((a, b) => a - b);
  const middle = (times.length - 1) / 2;
  const median = times.length ? (times[Math.floor(middle)] + times[Math.ceil(middle)]) / 2 : 0;
  const cost = results.reduce((sum, r) => sum + r.costUsd, 0);
  const statuses = [...new Set(failed.map(r => r.status ?? "none"))].join(", ");
  return [
    `${(["exact", "wrong", "couldn't read", "invented"] as const).map(count).join(", ")}, of ${scored.length}`,
    `clocks right ${clocks.filter(r => r.clockRight).length} of ${clocks.length}`,
    `cost $${cost.toFixed(4)}, median ${median.toFixed(1)} s`,
    ...(failed.length ? [
      `service failures ${failed.length} (status ${statuses})`,
      "The check is incomplete: the service failed, so these numbers can't decide it.",
    ] : []),
  ];
}
