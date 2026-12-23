// Hotel links as text only: nothing here visits a site.
import { checkInProblem, checkOutProblem, possibleGuests } from "./stay";
import type { Target } from "./types";

// The host is compared after parsing, so booking.com.evil.io doesn't pass.
function isBooking(url: URL): boolean {
  const host = url.hostname.replace(/\.$/, "");
  return host === "booking.com" || host.endsWith(".booking.com");
}

export function cleanHotelUrl(url: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url.trim());
  } catch {
    return null;
  }
  const { protocol, username, password, host, pathname, search } = parsed;
  if (protocol !== "https:" || username || password) return null;
  // On Booking.com a tracking parameter could change the price. Elsewhere a parameter may name the hotel.
  return `https://${host}${pathname}${isBooking(parsed) ? "" : search}`;
}

export const isBookingLink = (url: string) => isBooking(new URL(url));

// Something has to follow /hotel/, or it names no hotel.
export const isBookingHotelPage = (url: string) => isBookingLink(url) && /^\/hotel\/.*[^/]/.test(new URL(url).pathname);

export function hotelUrl(target: Extract<Target, { kind: "hotel" }>): string {
  if (!isBooking(new URL(target.url))) return target.url;
  const stay = new URLSearchParams({
    checkin: target.checkIn, checkout: target.checkOut, group_adults: String(target.guests),
    no_rooms: "1", selected_currency: "USD",
  });
  return `${cleanHotelUrl(target.url)}?${stay}`;
}

/** "/hotel/ng/eko-hotels-suites.en-gb.html" is "Eko Hotels Suites". */
function nameIn(pathname: string): string | null {
  const slug = /^\/hotel\/[a-z]{2}\/([^/.]+)(\.[a-z-]+)?\.html$/i.exec(pathname)?.[1];
  if (!slug) return null;
  try {
    const words = decodeURIComponent(slug).split("-").filter(Boolean);
    return words.map(([first, ...rest]) => first!.toUpperCase() + rest.join("")).join(" ").normalize("NFC");
  } catch {
    return null; // not written as an address writes letters
  }
}

export type Said = { hotelName?: string; checkIn?: string; checkOut?: string; guests?: number };

/** What the link to a hotel's page on Booking.com says about the stay. Whatever the form would refuse is left out. */
export function readHotelLink(link: string, today: string): Said {
  const clean = cleanHotelUrl(link);
  if (!clean || !isBookingHotelPage(clean)) return {};
  const { pathname, searchParams } = new URL(link.trim());
  const said: Said = {};

  const hotelName = nameIn(pathname);
  if (hotelName && [...hotelName].length <= 100) said.hotelName = hotelName;

  const [checkIn, checkOut] = [searchParams.get("checkin"), searchParams.get("checkout")];
  const from = checkIn !== null && !checkInProblem(checkIn, today);
  if (from && (checkOut === null || !checkOutProblem(checkIn, checkOut))) said.checkIn = checkIn;
  if (checkOut !== null && (from ? said.checkIn : checkIn === null && !checkInProblem(checkOut, today))) said.checkOut = checkOut;

  const guests = Number(searchParams.get("group_adults") ?? NaN);
  if (possibleGuests(guests)) said.guests = guests;
  return said;
}
