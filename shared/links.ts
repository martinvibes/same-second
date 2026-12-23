// Hotel links as text only: nothing here visits a site.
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
