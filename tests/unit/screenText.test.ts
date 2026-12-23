import { describe, expect, test } from "vitest";
import { readDate, readGuests, readTaxes, sameName, sameOption } from "../../shared/screenText";

describe("names", () => {
  test("ignores case, spaces and punctuation in any alphabet", () => {
    expect(sameName("Lekki Phase 1", "lekki phase-1")).toBe(true);
    expect(sameName("Отель «Мир»", "отель мир")).toBe(true);
    expect(sameName("Lekki Phase 1", "Lekki Phase 2")).toBe(false);
  });

  test("never matches on nothing", () => expect(sameName("—", "...")).toBe(false));

  test.each(["Uber X", "UberX", "X"])("%s is UberX in the Uber app", name => {
    expect(sameOption(name, "UberX", "Uber")).toBe(true);
    expect(sameOption("UberX", name, "Uber")).toBe(true);
  });

  test("keeps different ride types apart", () => {
    expect(sameOption("Comfort", "UberX", "Uber")).toBe(false);
    expect(sameOption("UberXL", "UberX", "Uber")).toBe(false);
  });
});

describe("readDate", () => {
  test.each([
    ["28 Dec", { month: 12, day: 28, year: null }],
    ["28 December 2026", { month: 12, day: 28, year: 2026 }],
    ["Dec 28", { month: 12, day: 28, year: null }],
    ["December 28, 2026", { month: 12, day: 28, year: 2026 }],
    ["Mon, 28 Dec", { month: 12, day: 28, year: null }],
    ["Monday, December 28th, 2026", { month: 12, day: 28, year: 2026 }],
    ["2026-12-28", { month: 12, day: 28, year: 2026 }],
    ["28/12/2026", { month: 12, day: 28, year: 2026 }],
    ["12/28/2026", { month: 12, day: 28, year: 2026 }],
    ["05.05.2026", { month: 5, day: 5, year: 2026 }],
    ["29 Feb", { month: 2, day: 29, year: null }],
    ["Tues, 29 Dec", { month: 12, day: 29, year: null }],
    ["Thur 31 Dec", { month: 12, day: 31, year: null }],
    ["Thurs, Dec 31", { month: 12, day: 31, year: null }],
    ["4 Sept", { month: 9, day: 4, year: null }],
    ["Sept 4, 2026", { month: 9, day: 4, year: 2026 }],
  ])("reads %s", (text, date) => expect(readDate(text)).toEqual(date));

  test.each([
    "03/04", "03/04/2026", "31 Feb", "29 Feb 2027", "2026-13-01", "28 Decem", "Dec", "tomorrow",
    "28 Dec - 30 Dec", "28/12/26",
  ])("can't read %s", text => expect(readDate(text)).toBeNull());
});

describe("readGuests", () => {
  test.each([
    ["2 guests", 2], ["1 guest", 1], ["2 adults", 2], ["2 adults · 1 child", 3], ["2 adults, 0 children", 2],
    ["1 room,2 adults", 2],
    ["1 room · 2 adults · 2 children", 4], ["2 guests, 1 room, 3 nights", 2], ["1 room for 2 adults", 2],
  ])("reads %s", (text, count) => expect(readGuests(text)).toBe(count));

  test.each([
    "1 room", "2 children", "0 guests", "two adults", "1-2 guests", "2.5 guests", "2 adults, 1 infant",
    "3 guests (2 adults)", "3 guests, 2 adults", "2 adults 2 adults", "2 guests max",
  ])("can't read %s", text => expect(readGuests(text)).toBeNull());
});

describe("readTaxes", () => {
  test.each([
    "Includes taxes and fees", "Including all taxes", "Includes fees and taxes", "Taxes and fees included",
    "VAT included", "Price incl. VAT", "Inclusive of all taxes", "Total includes GST", "Taxes & charges are included",
    "  Price   INCLUDES taxes and fees. ",
  ])("%s is included", text => expect(readTaxes(text)).toBe("included"));

  test.each([
    "+₦12,000 taxes and fees", "+ NGN 12,000 taxes and fees", "+ taxes and fees", "+US$12 taxes and fees",
    "+ fees and taxes", "plus ₦500 VAT", "+12,000 taxes", "Excluding taxes", "Excl. VAT", "Excludes taxes and fees",
    "Taxes not included", "Taxes and fees are not included", "Does not include taxes", "Not including taxes",
    "Taxes extra", "Taxes and fees excluded.",
  ])("%s is excluded", text => expect(readTaxes(text)).toBe("excluded"));

  // Anything not understood from end to end. The result then says the tax basis isn't known.
  test.each([
    null, "", "Free cancellation", "Includes breakfast", "Taxes may apply", "May include taxes", "Some taxes included",
    "Includes taxes. Breakfast not included", "Includes taxes. Breakfast extra", "No fees payable at the hotel",
    "+ Free cancellation · Includes taxes", "Includes fees plus taxes", "₦5,000 plus taxes", "+₦12,000 in taxes",
    "Room + ₦500 tax", "Doesn’t include taxes", "Before taxes", "+ 5% VAT", "+ ₦500 cashback, no taxes",
    "+ ₦500 off city tax", "+₦5,000-₦6,000 taxes", "Includes fees", "Excluding fees",
    "Excludes ₦5,000 city tax", "Excluding NGN 5,000 tourist tax", "Excl. 7.5% local taxes", "+₦500 city tax",
    "+ $4 resort fee", "City tax payable at the property", "Taxes and fees due at the hotel",
    "Tourist tax of €3 collected on arrival", "City tax not included", "City tax: ₦500 payable at property",
    "Excludes: city tax", "City tax is charged separately", "Additional city tax applies",
    "Includes VAT. Excludes ₦5,000 city tax", "Includes VAT · +₦500 city tax",
    "Includes taxes. City tax payable at the property", "Includes taxes, excluding local tax",
    "Taxes included except tourist tax", "VAT included, city tax not included",
    "Includes taxes · + city tax", "Includes VAT, plus NGN 2,000 per night tourist levy",
    "Includes taxes and fees. Resort fee due at the hotel", "Includes VAT. Tourist tax collected on arrival",
    "Includes taxes. Pay the city tax at the property", "Including VAT. Does not include ₦500 local tax",
    "Includes VAT. City tax: ₦500 payable at property", "Includes VAT. Excludes: city tax",
    "Includes VAT. City tax is charged separately", "Includes VAT. Additional city tax applies",
  ])("%s is not shown", text => expect(readTaxes(text)).toBe("not_shown"));
});
