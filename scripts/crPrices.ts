// The price totals from Consumer Reports' Instacart files. Plain code, no files and no network.
// The files aren't ours, so they're only ever read as text.
import { parsePrice, priceSpread } from "../shared/money.ts";

// An item is one product at one store, with at least this many prices recorded.
const MIN_PRICES = 5;

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  // A field in quotes (where "" is one quote), or a plain one, then what ends it.
  const field = /(?:"((?:[^"]|"")*)"|([^",\r\n]*))(,|\r?\n|$)/y;
  const body = text.replace(/^\uFEFF/, "");
  while (field.lastIndex < body.length || row.length > 0) {
    const match = field.exec(body);
    if (!match) throw new Error("The CSV has a quoted field that isn't closed properly.");
    const [, quoted, plain, end] = match;
    row.push(quoted === undefined ? plain : quoted.replaceAll('""', '"'));
    if (end !== ",") {
      rows.push(row);
      row = [];
    }
  }
  return rows;
}

export function analysePrices(files: string[]) {
  const items: number[][] = [];
  let unreadableCells = 0;
  for (const file of files) {
    // The first row after the header holds the product names.
    const [header = [], , ...rows] = parseCsv(file);
    const store = header.indexOf("Store");
    const columns = header.flatMap((name, i) => (name.includes("(sale price)") ? [i] : []));
    if (store < 0 || columns.length === 0) throw new Error("The file has no Store or sale price column.");
    for (const name of new Set(rows.map(row => row[store]).filter(Boolean))) {
      const shoppers = rows.filter(row => row[store] === name);
      for (const column of columns) {
        const amounts: number[] = [];
        for (const row of shoppers) {
          const cell = row[column]?.trim();
          if (!cell) continue;
          const price = parsePrice(cell, "USD");
          if (!price || price.isRange) unreadableCells++;
          else amounts.push(price.amountMinor);
        }
        if (amounts.length >= MIN_PRICES) items.push(amounts);
      }
    }
  }
  const gaps = items.map(priceSpread).filter(s => s.distinct > 1).map(s => s.gapPct);
  const average = gaps.reduce((sum, gap) => sum + gap, 0) / (gaps.length || 1);
  return {
    items: items.length,
    itemsWithSeveralPrices: gaps.length,
    averageGapPct: Math.round(average * 10) / 10,
    largestGapPct: Math.max(0, ...gaps),
    unreadableCells,
    minPrices: MIN_PRICES,
  };
}

/** The new proof.json: new price totals, and whatever the reader check had put there. */
export function nextProof(existing: string | null, prices: object): string {
  const reader = existing === null ? null : (JSON.parse(existing).reader ?? null);
  return `${JSON.stringify({ prices, reader }, null, 2)}\n`;
}
