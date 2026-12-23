import { describe, expect, test } from "vitest";
import { cleanHotelUrl, hotelUrl, readHotelLink } from "../../shared/links";
import type { Target } from "../../shared/types";

test.each([
  "javascript:alert(1)", "http://www.booking.com/hotel/de/x.html", "ftp://booking.com/x", "booking.com/hotel/de/x.html",
  "https://user:pw@www.booking.com/hotel/de/x.html", "https://user@example.com/x", "", "not a link",
])("refuses %j", url => {
  expect(cleanHotelUrl(url)).toBeNull();
});

test("drops every parameter and the # part from a Booking.com link", () => {
  expect(cleanHotelUrl("  https://www.booking.com/hotel/de/adlon.en-gb.html?aid=1&label=x#rooms "))
    .toBe("https://www.booking.com/hotel/de/adlon.en-gb.html");
  expect(cleanHotelUrl("https://BOOKING.com/hotel/de/x.html?aid=1")).toBe("https://booking.com/hotel/de/x.html");
  expect(cleanHotelUrl("https://www.booking.com./hotel/de/x.html?aid=1")).toBe("https://www.booking.com./hotel/de/x.html");
});

test.each(["booking.com.evil.io", "evilbooking.com"])("%s isn't treated as Booking.com", host => {
  expect(cleanHotelUrl(`https://${host}/x?aid=1&label=x#top`)).toBe(`https://${host}/x?aid=1&label=x`);
});

const hotel = (url: string): Extract<Target, { kind: "hotel" }> => ({
  kind: "hotel", app: "booking", appName: "Booking.com", url, hotelName: "Adlon",
  checkIn: "2027-01-05", checkOut: "2027-01-07", guests: 2, option: "Double",
});

test("adds the stay to a Booking.com link", () => {
  expect(hotelUrl(hotel("https://www.booking.com/hotel/de/adlon.html"))).toBe(
    "https://www.booking.com/hotel/de/adlon.html?checkin=2027-01-05&checkout=2027-01-07&group_adults=2&no_rooms=1&selected_currency=USD");
});

test("leaves another site's link as it is", () => {
  const url = "https://booking.com.evil.io/x?hotel=7";
  expect(hotelUrl(hotel(url))).toBe(url);
});

describe("what a Booking.com link says about the stay", () => {
  const TODAY = "2026-12-23";
  const page = "https://www.booking.com/hotel/ng/eko-hotels-suites.html";
  const read = (url: string) => readHotelLink(url, TODAY);

  test("the hotel, the dates and the adults", () => {
    expect(read(`  ${page}?aid=1&checkin=2027-01-05&checkout=2027-01-07&group_adults=3&no_rooms=1#rooms `)).toEqual(
      { hotelName: "Eko Hotels Suites", checkIn: "2027-01-05", checkOut: "2027-01-07", guests: 3 });
  });
  test.each([
    ["https://www.booking.com/hotel/de/adlon.en-gb.html", "Adlon"],
    ["https://booking.com/hotel/gb/the-ritz-london.zh-cn.html", "The Ritz London"],
    ["https://www.booking.com/hotel/it/citt%C3%A0-bella.html", "Città Bella"],
    ["https://www.booking.com/hotel/us/21-club.html", "21 Club"],
    ["https://www.booking.com/hotel/de/a--b-.html", "A B"],
  ])("the name in %s", (url, hotelName) => expect(read(url)).toEqual({ hotelName }));

  test.each([
    "", "not a link", "eko-hotels-suites.html", "http://www.booking.com/hotel/ng/eko.html?checkin=2027-01-05",
    "https://booking.com.evil.io/hotel/ng/eko.html?checkin=2027-01-05&group_adults=2", "https://agoda.com/eko?checkin=2027-01-05",
    "https://www.booking.com/searchresults.html?ss=Lagos&checkin=2027-01-05&checkout=2027-01-07", "https://www.booking.com/hotel/",
  ])("nothing is read from %j", url => expect(read(url)).toEqual({}));

  test.each([
    ["no such day", "checkin=2027-02-30&checkout=2027-13-01", {}],
    ["not a date", "checkin=tomorrow&checkout=", {}],
    ["dates that have passed", "checkin=2026-12-01&checkout=2026-12-03", {}],
    ["leaving before arriving", "checkin=2027-01-05&checkout=2027-01-04", {}],
    ["a stay that's too long", "checkin=2027-01-05&checkout=2027-03-05", {}],
    ["only the first day", "checkin=2027-01-05", { checkIn: "2027-01-05" }],
    ["only the last day", "checkout=2027-01-07", { checkOut: "2027-01-07" }],
    ["no guests, and too many", "group_adults=0", {}], ["no guests, and too many", "group_adults=13", {}],
    ["not a number", "group_adults=two", {}], ["half a guest", "group_adults=1.5", {}],
  ])("impossible values are left out: %s (%s)", (_, stay, said) =>
    expect(read(`${page}?${stay}`)).toEqual({ hotelName: "Eko Hotels Suites", ...said }));

  test("a name that's broken, or longer than the form takes, is left out", () => {
    expect(read("https://www.booking.com/hotel/xx/%E0%A4%A.html")).toEqual({});
    expect(read(`https://www.booking.com/hotel/xx/${"a".repeat(101)}.html`)).toEqual({});
  });
});
