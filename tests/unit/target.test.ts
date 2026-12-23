import { expect, test } from "vitest";
import { cleanTarget } from "../../shared/target";
import type { Target } from "../../shared/types";

const TODAY = "2026-12-23";
const ride: Target = { kind: "ride", app: "uber", appName: "x", pickup: " Central Station ", dropoff: "Airport", option: "UberX" };
const hotel: Target = {
  kind: "hotel", app: "booking", appName: "x", url: "https://www.booking.com/hotel/de/adlon.html?aid=1",
  hotelName: " Adlon ", checkIn: "2027-01-05", checkOut: "2027-01-07", guests: 2, option: " Double ",
};
const problem = (target: object) => {
  const result = cleanTarget(target as Target, TODAY);
  return "problem" in result ? result.problem : null;
};

test("trims the texts, names known apps and cleans the link", () => {
  expect(cleanTarget(ride, TODAY)).toEqual({ target: { ...ride, appName: "Uber", pickup: "Central Station" } });
  expect(cleanTarget({ ...ride, app: "bolt" }, TODAY)).toMatchObject({ target: { appName: "Bolt" } });
  expect(cleanTarget(hotel, TODAY)).toEqual({ target: {
    ...hotel, appName: "Booking.com", url: "https://www.booking.com/hotel/de/adlon.html", hotelName: "Adlon", option: "Double",
  } });
  expect(cleanTarget({ ...ride, app: "other", appName: " Lyft " }, TODAY)).toMatchObject({ target: { appName: "Lyft" } });
  expect(cleanTarget({ ...hotel, app: "other", appName: "Agoda", url: "https://agoda.com/h?id=7" }, TODAY))
    .toMatchObject({ target: { appName: "Agoda", url: "https://agoda.com/h?id=7" } });
});

test.each([
  ["ride", "pickup", 120], ["ride", "dropoff", 120], ["ride", "option", 80],
  ["hotel", "hotelName", 100], ["hotel", "option", 80],
] as const)("%s %s takes 1 to %i characters", (kind, field, max) => {
  const base = kind === "ride" ? ride : hotel;
  expect(problem({ ...base, [field]: "  " })).not.toBeNull();
  expect(problem({ ...base, [field]: "a".repeat(max + 1) })).not.toBeNull();
  expect(problem({ ...base, [field]: "a".repeat(max) })).toBeNull();
});

test("another app needs a name of 1 to 40 characters", () => {
  expect(problem({ ...ride, app: "other", appName: " " })).not.toBeNull();
  expect(problem({ ...ride, app: "other", appName: "a".repeat(41) })).not.toBeNull();
  expect(problem({ ...ride, app: "other", appName: "a".repeat(40) })).toBeNull();
});

test("the app has to fit the kind", () => {
  expect(problem({ ...ride, app: "booking" })).not.toBeNull();
  expect(problem({ ...hotel, app: "uber" })).not.toBeNull();
  expect(problem({ ...hotel, app: "bolt" })).not.toBeNull();
});

test.each([
  [{ checkIn: "2027-02-30", checkOut: "2027-03-05" }], [{ checkOut: "2027-1-7" }], [{ checkIn: "" }],
  [{ checkOut: "2027-13-01" }], [{ checkOut: "2027-01-05" }], [{ checkOut: "2027-01-04" }],
  [{ checkOut: "2027-02-05" }], [{ checkIn: "2026-12-21", checkOut: "2026-12-24" }],
  [{ guests: 0 }], [{ guests: 13 }], [{ guests: 1.5 }],
])("refuses %j", change => {
  expect(problem({ ...hotel, ...change })).not.toBeNull();
});

test.each([
  [{ checkOut: "2027-02-04" }], [{ checkIn: "2026-12-22", checkOut: "2026-12-24" }], [{ guests: 1 }], [{ guests: 12 }],
])("accepts %j", change => {
  expect(problem({ ...hotel, ...change })).toBeNull();
});

test("a Booking.com link has to be a hotel page", () => {
  const message = "Open the hotel's page on Booking.com and copy the link from there.";
  expect(problem({ ...hotel, url: "https://www.booking.com/searchresults.html?ss=Berlin" })).toBe(message);
  expect(problem({ ...hotel, url: "https://booking.com.evil.io/hotel/de/x.html" })).toBe(message);
  expect(problem({ ...hotel, url: "http://www.booking.com/hotel/de/x.html" })).toBe(message);
});

test("another site needs a safe link that isn't huge", () => {
  const other = { ...hotel, app: "other", appName: "Agoda" };
  expect(problem({ ...other, url: "javascript:alert(1)" })).not.toBeNull();
  expect(problem({ ...other, url: `https://agoda.com/${"a".repeat(2000)}` })).not.toBeNull();
});

const RIDE_TEXTS = ["pickup", "dropoff", "option"] as const;

test("no text may look blank", () => {
  for (const blank of ["\u200b", "\u3164 \u2800", "\u202e", "\u0000"]) {
    for (const field of RIDE_TEXTS) expect(problem({ ...ride, [field]: blank })).not.toBeNull();
    for (const field of ["hotelName", "option"]) expect(problem({ ...hotel, [field]: blank })).not.toBeNull();
    expect(problem({ ...ride, app: "other", appName: blank })).not.toBeNull();
  }
});

test("control characters, direction overrides and line breaks aren't stored", () => {
  const typed = " Main\u202e\u0000 \r\n\u2067 Station ";
  expect(cleanTarget({ ...ride, pickup: typed }, TODAY)).toMatchObject({ target: { pickup: "Main Station" } });
  expect(cleanTarget({ ...hotel, hotelName: typed }, TODAY)).toMatchObject({ target: { hotelName: "Main Station" } });
  expect(cleanTarget({ ...ride, app: "other", appName: "Ly\u202dft" }, TODAY)).toMatchObject({ target: { appName: "Lyft" } });
});

test.each([
  "https://www.booking.com/hotel/", "https://www.booking.com/hotel//", "https://www.booking.com/searchresults.html?ss=Berlin",
  "https://booking.com/", "https://secure.booking.com/hotel/?x=1",
])("%s is no hotel page, whichever app is chosen", url => {
  const message = "Open the hotel's page on Booking.com and copy the link from there.";
  expect(problem({ ...hotel, url })).toBe(message);
  expect(problem({ ...hotel, app: "other", appName: "Agoda", url })).toBe(message);
});

test("a Booking.com hotel page is fine under another name", () => {
  expect(problem({ ...hotel, app: "other", appName: "Genius" })).toBeNull();
});
