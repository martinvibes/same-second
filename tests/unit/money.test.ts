import { describe, expect, test } from "vitest";
import { formatPrice, parsePrice, priceSpread, splitFare } from "../../shared/money";

const price = (amountMinor: number, currency: string | null, certain: boolean, isRange = false) =>
  ({ amountMinor, currency, certain, isRange });

describe("parsePrice", () => {
  test.each([
    ["₦9,800", 980000, "NGN", true], ["US$24.90", 2490, "USD", true], ["$24.90", 2490, "USD", false],
    ["1.234,56 €", 123456, "EUR", true], ["£1,943", 194300, "GBP", true], ["NGN 9800.50", 980050, "NGN", true],
    ["¥1,200", 1200, "JPY", false],
  ])("%s", (t, amountMinor, currency, certain) =>
    expect(parsePrice(t)).toEqual({ amountMinor, currency, certain, isRange: false }));

  test("a range is flagged", () => expect(parsePrice("₦2,000 - ₦2,500")?.isRange).toBe(true));
  test.each(["Free", "10% off", "", "8:14"])("%s is not a price", t => expect(parsePrice(t)).toBeNull());

  test.each(["9800", "9,800", " 9 800 ", "9.800"])("a typed bare number %j", t =>
    expect(parsePrice(t)).toEqual(price(980000, null, false)));

  test.each([
    ["CA$5", "CAD"], ["A$5", "AUD"], ["NZ$5", "NZD"], ["HK$5", "HKD"], ["R$5", "BRL"],
    ["GH₵5", "GHS"], ["KSh 5", "KES"], ["₹5", "INR"], ["5 CHF", "CHF"], ["$5 CAD", "CAD"],
  ])("%s names one currency", (t, currency) => expect(parsePrice(t)).toEqual(price(500, currency, true)));

  test.each(["₦9,800 total", "Total: ₦9,800.", "2 nights ₦9,800", "₦9,800 · 3 min away", "₦9 800", "₦9\u00a0800", "₦9\u202f800", "₦9'800", "₦9.800"])(
    "words and thousands marks in %j", t => expect(parsePrice(t)).toEqual(price(980000, "NGN", true)));

  test("a 3-decimal currency reads a final dot and 3 digits as decimals", () => {
    expect(parsePrice("KWD 1.250")).toEqual(price(1250, "KWD", true));
    expect(parsePrice("KWD 1,250")).toEqual(price(1250000, "KWD", true));
  });

  test.each([
    ["₦2,000–2,500", 200000, "NGN", true], ["$12-15", 1200, "USD", false], ["2.000 € - 2.500 €", 200000, "EUR", true],
  ])("range %s gives the low end", (t, amountMinor, currency, certain) =>
    expect(parsePrice(t)).toEqual(price(amountMinor, currency, certain, true)));

  test.each([
    "2 nights", "3 min", "9800 total",
    "₦12,000 ₦9,800", "₦9,800 12,000", "$5 or €4", "€5 USD", "₦2,500 - ₦2,000", "₦2,000 - $2,500",
    "₦0", "0", "-₦500", "- ₦500", "₦-500", "-9800", "₦99,999,999,999,999,999",
    "₦9,80,0", "₦98,00.000", "1,234,56 €", "₦0,500", "₦9.8", "₦9,8000", "9800.5", "¥12.50",
    "MX$50", "C$5", "Rs500", "₱500", "₦9.8k", "$12k", "€.50", ".50 €",
  ])("%j is not guessed at", t => expect(parsePrice(t)).toBeNull());
});

describe("formatPrice", () => {
  test.each([
    [980000, "NGN", "₦9,800"], [980050, "NGN", "₦9,800.50"], [2490, "USD", "US$24.90"],
    [194300, "GBP", "£1,943"], [1200, "JPY", "¥1,200"], [500, "CAD", "CA$5"], [500, "AUD", "A$5"],
  ])("%i %s", (amount, currency, text) => expect(formatPrice(amount, currency)).toBe(text));

  test.each(["NGN", "USD", "GBP", "EUR", "JPY", "KWD", "GHS", "KES", "CAD"])("%s reads back", currency =>
    expect(parsePrice(formatPrice(123000, currency))?.amountMinor).toBe(123000));
});

test("spread", () => expect(priceSpread([980000, 1120000, 1240000]))
  .toEqual({ distinct: 3, low: 980000, high: 1240000, gapPct: 26.5 }));

describe("splitFare", () => {
  test.each([
    [980000, 3, "NGN", 326700, 326600],
    [2490, 4, "USD", 623, 621],
    [1200, 5, "JPY", 240, 240],
  ])("split %i between %i", (total, people, cur, eachMinor, bookerMinor) => {
    expect(splitFare(total, people, cur)).toEqual({ eachMinor, bookerMinor });
    expect(eachMinor * (people - 1) + bookerMinor).toBe(total);
  });
  test.each([[980000, 1], [980000, 0], [980000, 9], [0, 3], [980000, 2.5], [-100, 2], [100.5, 2]])(
    "no split for %d, %d", (t, n) => expect(splitFare(t, n, "NGN")).toBeNull());
  test("the booker never pays less than nothing", () => expect(splitFare(300, 8, "NGN")).toBeNull());
});
