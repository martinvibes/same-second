import { expect, test } from "vitest";
import { cleanHotelUrl, hotelUrl } from "../../shared/links";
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
