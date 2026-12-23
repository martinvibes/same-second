import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { loadStudy } from "../../scripts/crFiles";
import { analysePrices, nextProof, parseCsv } from "../../scripts/crPrices";
import proof from "../../src/data/proof.json";

describe("reading CSV", () => {
  test("keeps commas, quotes and line breaks inside quoted fields", () => {
    expect(parseCsv('a,b\n"1,5","say ""hi""\nthere"\n')).toEqual([["a", "b"], ["1,5", 'say "hi"\nthere']]);
  });

  test("handles CRLF, a byte order mark, empty fields and no final line break", () => {
    expect(parseCsv("\uFEFFa,b,c\r\n1,,\r\n,2,3")).toEqual([["a", "b", "c"], ["1", "", ""], ["", "2", "3"]]);
  });

  test("refuses a quoted field that never ends", () => {
    expect(() => parseCsv('a\n"b')).toThrow("quoted");
  });
});

// A made-up study: a header, a row of product names, then one row per shopper.
function table(rows: string[][]): string {
  const header = ["Respondent ID", "Product 1 (sale price)", "Product 1 (original price)", "Product 2 (sale price)", "Store"];
  const names = ["", "Pears", "Pears", "Rice", ""];
  return [header, names, ...rows].map(row => row.map(cell => `"${cell}"`).join(",")).join("\n");
}
const shoppers = (store: string, first: string[], second: string[] = []) =>
  first.map((price, i) => ["id", price, "$99.00", second[i] ?? "", store]);

describe("counting prices", () => {
  test("an item is one product at one store with at least 5 prices", () => {
    const north = shoppers("North", ["$2.00", "$2.00", "$2.00", "$2.00", "$2.50"], ["$4.00", "$4.00", "$4.00", "$4.00"]);
    const south = shoppers("South", ["$3.00", "$3.00", "$3.00", "$3.00", "$3.00"]);
    expect(analysePrices([table([...north, ...south])])).toEqual({
      items: 2, itemsWithSeveralPrices: 1, averageGapPct: 25, largestGapPct: 25, unreadableCells: 0, minPrices: 5,
    });
  });

  test("averages the gap over items with more than one price, across files", () => {
    const one = table(shoppers("North", ["$2.00", "$2.00", "$2.00", "$2.00", "$2.20"]));
    const two = table(shoppers("South", ["$2.00", "$2.00", "$2.00", "$2.00", "$2.40"],
      ["$1.00", "$1.00", "$1.00", "$1.00", "$1.00"]));
    expect(analysePrices([one, two])).toMatchObject({
      items: 3, itemsWithSeveralPrices: 2, averageGapPct: 15, largestGapPct: 20,
    });
  });

  test("counts cells that hold text but no single price, and not blank ones", () => {
    const rows = shoppers("North", ["$2.00", "", "n/a", "$2.00 - $3.00", "$2.00"]);
    expect(analysePrices([table(rows)])).toMatchObject({ items: 0, unreadableCells: 2 });
  });

  test("never takes the row of product names for a shopper", () => {
    const rows = shoppers("North", ["$2.00", "$2.00", "$2.00", "$2.00"]);
    expect(analysePrices([table(rows)])).toMatchObject({ items: 0, unreadableCells: 0 });
  });

  test("refuses a file without the columns it needs", () => {
    expect(() => analysePrices(["a,b\n1,2"])).toThrow("Store");
  });
});

describe("proof.json", () => {
  const prices = { items: 1 };

  test("starts with no reader result", () => {
    expect(JSON.parse(nextProof(null, prices))).toEqual({ prices, reader: null });
  });

  test("replaces the prices and keeps the reader result", () => {
    const old = JSON.stringify({ prices: { items: 9 }, reader: { exact: 3 } });
    expect(JSON.parse(nextProof(old, prices))).toEqual({ prices, reader: { exact: 3 } });
  });
});

describe("getting the study's files", () => {
  let dir: string;
  beforeEach(() => (dir = mkdtempSync(join(tmpdir(), "study-"))));
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  test("downloads once, then reads the saved copies", async () => {
    const asked: string[] = [];
    const get = async (url: string) => (asked.push(url), new Response(url.split("/").at(-1)));
    expect(await loadStudy(dir, get)).toEqual(["safeway.csv", "target.csv"]);
    expect(await loadStudy(dir, get)).toEqual(["safeway.csv", "target.csv"]);
    expect(asked).toHaveLength(2);
  });

  test("answers null with no internet", async () => {
    expect(await loadStudy(dir, async () => { throw new TypeError("fetch failed"); })).toBeNull();
  });

  test("fails, and saves nothing, when the server refuses", async () => {
    await expect(loadStudy(dir, async () => new Response("gone", { status: 404 }))).rejects.toThrow("404");
    expect(existsSync(join(dir, "safeway.csv"))).toBe(false);
  });
});

test("the published data gives the numbers in proof.json", { timeout: 60_000 }, async ({ skip }) => {
  const files = await loadStudy();
  if (!files) return skip("No internet, and no saved copy of the study's files.");
  const found = analysePrices(files);
  expect(found).toMatchObject({ items: 96, itemsWithSeveralPrices: 69, averageGapPct: 11.8, largestGapPct: 23.4 });
  expect(proof.prices).toMatchObject(found);
});

test("proof.json holds totals only", () => {
  const text = readFileSync(new URL("../../src/data/proof.json", import.meta.url), "utf8");
  expect(Object.values(proof.prices).some(Array.isArray)).toBe(false);
  expect(text).not.toMatch(/Respondent|Safeway-|Target-|\$\d/);
});
