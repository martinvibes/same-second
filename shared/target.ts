// What a room looks up, checked the same way by the form and the server.
import { cleanHotelUrl, isBookingHotelPage, isBookingLink } from "./links";
import { cleanText, visibleText } from "./text";
import type { Target } from "./types";

type Result = { target: Target } | { problem: string };

const DAY_MS = 86_400_000;
const MAX_URL = 2000;
const APP_NAMES = { uber: "Uber", bolt: "Bolt", booking: "Booking.com" };

// Days since 1970, or null if there's no such date (2027-02-30).
function day(date: string): number | null {
  const ms = Date.parse(`${date}T00:00:00Z`);
  const real = /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(ms) && new Date(ms).toISOString().startsWith(date);
  return real ? ms / DAY_MS : null;
}

const trimmed = (text: string, max: number) => {
  const clean = cleanText(text);
  return visibleText(clean) && [...clean].length <= max ? clean : null;
};

export function cleanTarget(target: Target, today: string): Result {
  const { kind, app } = target;
  if (kind === "ride" && app === "booking") return { problem: "Choose Uber, Bolt or another app." };
  if (kind === "hotel" && (app === "uber" || app === "bolt")) return { problem: "Choose Booking.com or another site." };
  const appName = app === "other" ? trimmed(target.appName, 40) : APP_NAMES[app];
  if (!appName) return { problem: "Type the app's name, in 40 characters or fewer." };
  const option = trimmed(target.option, 80);

  if (target.kind === "ride") {
    const pickup = trimmed(target.pickup, 120);
    const dropoff = trimmed(target.dropoff, 120);
    if (!pickup) return { problem: "Type the pickup place, in 120 characters or fewer." };
    if (!dropoff) return { problem: "Type the drop-off place, in 120 characters or fewer." };
    if (!option) return { problem: "Type the ride type, in 80 characters or fewer." };
    return { target: { kind: "ride", app, appName, pickup, dropoff, option } };
  }

  const { checkIn, checkOut, guests } = target;
  const hotelName = trimmed(target.hotelName, 100);
  if (!hotelName) return { problem: "Type the hotel's name, in 100 characters or fewer." };
  if (!option) return { problem: "Type the room, in 80 characters or fewer." };
  const first = day(checkIn);
  const last = day(checkOut);
  if (first === null || last === null) return { problem: "Choose a real check-in date and check-out date." };
  if (last <= first) return { problem: "Choose a check-out date after the check-in date." };
  if (last - first > 30) return { problem: "Choose 30 nights or fewer." };
  // Yesterday is allowed: for someone further west it's still today.
  if (first < day(today)! - 1) return { problem: "Choose a check-in date that hasn't passed." };
  if (!Number.isInteger(guests) || guests < 1 || guests > 12) return { problem: "Choose from 1 to 12 guests." };
  const url = cleanHotelUrl(target.url);
  // Any Booking.com link loses its parameters, so it has to be a hotel page whichever app was chosen.
  if ((app === "booking" || (url && isBookingLink(url))) && !(url && isBookingHotelPage(url)))
    return { problem: "Open the hotel's page on Booking.com and copy the link from there." };
  if (!url) return { problem: "Paste a link that starts with https://" };
  if (url.length > MAX_URL) return { problem: "That link is too long. Copy a shorter link to the hotel." };
  return { target: { kind: "hotel", app, appName, url, hotelName, checkIn, checkOut, guests, option } };
}
