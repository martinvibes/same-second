import { describe, expect, test, vi } from "vitest";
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

  test.each(["₦9,800 total", "Total: ₦9,800.", "₦9,800/night", "₦9,800 min fare", "₦9 800", "₦9\u00a0800", "₦9\u202f800", "₦9'800", "₦9.800"])(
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
    "2 nights ₦9,800", "₦9,800 · 3 min away", "1.234,56 € 2 nights",
    "₦12,000 ₦9,800", "₦9,800 12,000", "$5 or €4", "€5 USD", "₦2,500 - ₦2,000", "₦2,000 - $2,500",
    "₦0", "0", "-₦500", "- ₦500", "₦-500", "-9800", "₦99,999,999,999,999,999",
    "₦9,80,0", "₦98,00.000", "1,234,56 €", "₦0,500", "₦9.8", "₦9,8000", "9800.5", "¥12.50",
    "Rs500", "₦9.8k", "$12k", "€.50", ".50 €",
  ])("%j is not guessed at", t => expect(parsePrice(t)).toBeNull());
});

describe("Indian grouping", () => {
  test.each([
    ["₹1,23,456", 12345600], ["₹1,23,456.50", 12345650], ["₹12,34,567", 123456700],
  ])("%s", (t, amountMinor) => expect(parsePrice(t)).toEqual(price(amountMinor, "INR", true)));

  test("a typed bare number", () => expect(parsePrice("1,23,456")).toEqual(price(12345600, null, false)));

  test.each([
    "1,23,45", "₹1,23,45", "1.23.456", "₹1.23.456", "1 23 456", "₹1 23 456", "1 23 456 ₹",
    "₹123,45,678", "₹0,23,456", "₹1,234,56,789",
  ])("%j is not guessed at", t => expect(parsePrice(t)).toBeNull());
});

describe("more one-currency marks", () => {
  test.each([
    ["MX$5", "MXN"], ["C$5", "CAD"], ["S$5", "SGD"], ["NT$5", "TWD"], ["CN¥5", "CNY"], ["5 zł", "PLN"],
    ["₺5", "TRY"], ["฿5", "THB"], ["₱5", "PHP"], ["₪5", "ILS"], ["₴5", "UAH"], ["R5", "ZAR"], ["R 5", "ZAR"],
    ["R$5", "BRL"], ["US$5", "USD"],
  ])("%s", (t, currency) => expect(parsePrice(t)).toEqual(price(500, currency, true)));

  test.each([["JP¥1,200", "JPY"], ["₫1.200", "VND"], ["₩1,200", "KRW"]])("%s has no cents", (t, currency) =>
    expect(parsePrice(t)).toEqual(price(1200, currency, true)));

  test("R before a grouped number", () =>
    expect(parsePrice("Total R 1,200")).toEqual(price(120000, "ZAR", true)));

  test.each(["5 kr", "kr 5", "UberR85", "85 R", "85R", "ZR85", "NC$5"])("%j is not guessed at", t =>
    expect(parsePrice(t)).toBeNull());
});

describe("only one price, with nothing that could change it", () => {
  test.each([
    "₦9, 800", "₦9. 800", "₦9 ,800", "₦9, 800 total", "₦9  800", "₦9\n800", "₦9\t800", "₦9 80", "₦9 8000", "₦9·800",
    "£24. 90", "£24 90", "£24·90", "€12 50", "₦ 1 234 5", "9, 800 ₦", "12. 50 €",
    "₦12000 9800", "₦9,800 was 12000", "₦9８00",
    "₦98OO", "₦9.8k", "₦2,500pp", "$12-15k",
    "₦2 million", "₦2 m", "₦2 K", "₦2 b", "₦2 BN", "₦2 Thousand", "₦2 billion", "₦2 lakh", "₹2 crore", "2 NGN million",
    "ALL 3 ROOMS", "TOP 10 pick",
  ])("%j is not guessed at", t => expect(parsePrice(t)).toBeNull());

  test.each([["25zł", 2500, "PLN"], ["9800NGN", 980000, "NGN"]])("%s reads", (t, amountMinor, currency) =>
    expect(parsePrice(t)).toEqual(price(amountMinor, currency, true)));

  test.each(["ALL", "TOP", "TRY", "CUP", "COP", "MOP", "GEL", "PEN", "SOS"])(
    "%s counts only as the whole text with a number", code => {
      expect(parsePrice(`${code} 5`)).toEqual(price(500, code, true));
      expect(parsePrice(` 5 ${code} `)).toEqual(price(500, code, true));
      expect(parsePrice(`${code} 5 now`)).toBeNull();
    });

  test.each(["$12.500 COP", "COP $12.500", "COP 12.500", "$12.500COP", "COP$12.500"])("%s is in pesos", t =>
    expect(parsePrice(t)).toEqual(price(1250000, "COP", true)));

  test("a range in a word code", () =>
    expect(parsePrice("TRY 100-200")).toEqual(price(10000, "TRY", true, true)));

  test.each([
    "$12.500 COP total", "total COP $12.500", "₦9,800 TOP", "$12.500 (COP)", "COP: $12.500", "$5 (CAD)", "₦500 ₦600",
  ])("a visible code or mark in %j is not ignored", t => expect(parsePrice(t)).toBeNull());

  test.each(["₦9 OOO", "₦9 ooo", "₦9 O", "₦9OOO", "₦9,OOO", "₦9 OOO total", "9 OOO ₦", "OOO 500 €", "o 500 €"])(
    "letter O in place of zero in %j", t => expect(parsePrice(t)).toBeNull());

  test.each(["₦9,800 only", "₦9,800 off-peak"])("%s still reads", t =>
    expect(parsePrice(t)).toEqual(price(980000, "NGN", true)));

  test.each([["₦12,345.67", "NGN"], ["1.234,56 €", "EUR"]])(
    "%s broken up anywhere is read whole or not at all", (text, currency) => {
      const whole = parsePrice(text);
      expect(whole?.currency).toBe(currency);
      const broken = [" ", "  ", "\n", "·"].flatMap(gap =>
        Array.from({ length: text.length + 1 }, (_, at) => text.slice(0, at) + gap + text.slice(at)));
      const misread = broken.filter(t => {
        const read = parsePrice(t);
        return read !== null && JSON.stringify(read) !== JSON.stringify(whole);
      });
      expect(misread).toEqual([]);
    });
});

describe("currency decimals come from our own table", () => {
  const cases = [
    ["COP", 500], ["HUF", 500], ["IDR", 500], ["PKR", 500], ["UGX", 5], ["KWD", 5000],
  ] as const;

  test.each(cases)("%s 5 is %i", (code, amountMinor) =>
    expect(parsePrice(`${code} 5`)).toEqual(price(amountMinor, code, true)));

  test("whatever the engine says", () => {
    const real = Intl.NumberFormat.prototype.resolvedOptions;
    const spy = vi.spyOn(Intl.NumberFormat.prototype, "resolvedOptions").mockImplementation(
      function (this: Intl.NumberFormat) {
        return { ...real.call(this), minimumFractionDigits: 7, maximumFractionDigits: 7 };
      });
    try {
      expect(cases.map(([code]) => parsePrice(`${code} 5`)?.amountMinor)).toEqual(cases.map(([, minor]) => minor));
    } finally {
      spy.mockRestore();
    }
  });

  test.each(["HUF", "IDR", "PKR", "UGX"].flatMap(c => [[c, 1250000], [c, 12345600]] as const))(
    "%s %i reads back", (currency, amount) =>
      expect(parsePrice(formatPrice(amount, currency))).toEqual(price(amount, currency, true)));

  test("a whole peso amount shows no decimals", () =>
    expect(formatPrice(1250000, "COP").replace(/\s/g, " ")).toBe("COP 12,500"));
});

describe("formatPrice", () => {
  test.each([
    [980000, "NGN", "₦9,800"], [980050, "NGN", "₦9,800.50"], [2490, "USD", "US$24.90"],
    [194300, "GBP", "£1,943"], [1200, "JPY", "¥1,200"], [500, "CAD", "CA$5"], [500, "AUD", "A$5"],
  ])("%i %s", (amount, currency, text) => expect(formatPrice(amount, currency)).toBe(text));

  test.each(["NGN", "USD", "GBP", "EUR", "JPY", "KWD", "GHS", "KES", "CAD"])("%s reads back", currency =>
    expect(parsePrice(formatPrice(123000, currency))?.amountMinor).toBe(123000));

  const oneCurrency = ["NGN", "USD", "GBP", "EUR", "CAD", "MXN", "CNY", "INR", "ZAR", "KES", "GHS"];
  test.each(oneCurrency.flatMap(c => [[c, 980000], [c, 12345650]] as const))(
    "%s %i reads back with its currency", (currency, amount) =>
      expect(parsePrice(formatPrice(amount, currency))).toEqual(price(amount, currency, true)));

  test("yen reads back, but uncertain", () =>
    expect(parsePrice(formatPrice(1200, "JPY"))).toEqual(price(1200, "JPY", false)));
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

describe("parsePrice with a currency the owner gave", () => {
  test.each([
    ["1200", "JPY", 1200], ["1200", "NGN", 120000], ["0.500", "KWD", 500],
    ["$1.200", "CLP", 1200], ["$24.90", "CAD", 2490], ["₦9,800", "NGN", 980000],
  ])("reads %s as %s", (text, currency, amountMinor) => {
    expect(parsePrice(text, currency)).toEqual({ amountMinor, currency, certain: true, isRange: false });
  });

  test.each([
    ["₦9,800", "USD"], ["$24.90", "NGN"], ["about 1200", "JPY"], ["1200 each", "JPY"],
    ["1200-1300", "JPY"], ["abc", "USD"],
  ])("gives nothing for %s as %s", (text, currency) => {
    expect(parsePrice(text, currency)).toBeNull();
  });

  test("every mark in the text has to fit the given currency", () => {
    expect(parsePrice("$24 today", "TRY")).toBeNull(); // "$" isn't lira
    expect(parsePrice("Fare ₺24", "TRY")).toMatchObject({ amountMinor: 2400, currency: "TRY" });
  });
});
