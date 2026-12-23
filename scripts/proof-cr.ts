// Runs the app's price code on the data Consumer Reports published, and writes the totals to
// src/data/proof.json:
//
//   npm run proof
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { COMMIT, loadStudy } from "./crFiles.ts";
import { analysePrices, nextProof } from "./crPrices.ts";

const OUT = new URL("../src/data/proof.json", import.meta.url);
const REPO = "https://github.com/consumerreports/instacart";

// What Consumer Reports published, checked by hand against the README at this commit.
const published = {
  checkedOn: "2026-12-23",
  checkedAt: `${REPO}/blob/${COMMIT}/README.md`,
  article: "https://www.consumerreports.org/money/questionable-business-practices/"
    + "instacart-ai-pricing-experiment-inflating-grocery-bills-a1142182490/",
  testedFrom: "2025-09-04",
  severalPricesPct: 74,
  averageGapPct: 13,
  largestGapPct: 23,
  entriesLeftOut: 20,
};

const files = await loadStudy();
if (!files) {
  console.error("Couldn't download the study's files. Check the internet connection.");
  process.exit(1);
}
const prices = {
  checkedOn: new Date().toISOString().slice(0, 10),
  source: `${REPO}/tree/${COMMIT}`,
  commit: COMMIT,
  ...analysePrices(files),
  published,
};
writeFileSync(OUT, nextProof(existsSync(OUT) ? readFileSync(OUT, "utf8") : null, prices));
console.log(`${prices.itemsWithSeveralPrices} of ${prices.items} items had more than one price. `
  + `Average gap ${prices.averageGapPct}%, largest ${prices.largestGapPct}%, `
  + `${prices.unreadableCells} unreadable cells.`);
