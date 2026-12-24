// What a room looks up, checked the same way by the form and the server.
import { cleanHotelUrl, isBookingHotelPage, isBookingLink } from "./links";
import { checkInProblem, checkOutProblem, possibleGuests } from "./stay";
import { cleanText, visibleText } from "./text";
import type { Target } from "./types";

export type TargetField =
  "appName" | "pickup" | "dropoff" | "option" | "url" | "hotelName" | "checkIn" | "checkOut" | "guests";
type Result = { target: Target } | { problem: string; field?: TargetField };

const MAX_URL = 2000;
const APP_NAMES = { uber: "Uber", bolt: "Bolt", booking: "Booking.com" };

const trimmed = (text: string, max: number) => {
  const clean = cleanText(text);
  return visibleText(clean) && [...clean].length <= max ? clean : null;
};

/** The first thing wrong, in the order of the form, and which field it is. */
export function cleanTarget(target: Target, today: string): Result {
  const { kind, app } = target;
  if (kind === "ride" && app === "booking") return { problem: "Choose Uber, Bolt or another app." };
  if (kind === "hotel" && (app === "uber" || app === "bolt")) return { problem: "Choose Booking.com or another site." };
  const appName = app === "other" ? trimmed(target.appName, 40) : APP_NAMES[app];
  if (!appName) return { field: "appName", problem: "Type the app's name, in 40 characters or fewer." };
  const option = trimmed(target.option, 80);

  if (target.kind === "ride") {
    const pickup = trimmed(target.pickup, 120);
    const dropoff = trimmed(target.dropoff, 120);
    if (!pickup) return { field: "pickup", problem: "Type the pickup place, in 120 characters or fewer." };
    if (!dropoff) return { field: "dropoff", problem: "Type the drop-off place, in 120 characters or fewer." };
    if (!option) return { field: "option", problem: "Type the ride type, in 80 characters or fewer." };
    return { target: { kind: "ride", app, appName, pickup, dropoff, option } };
  }

  const { checkIn, checkOut, guests } = target;
  const url = cleanHotelUrl(target.url);
  // Any Booking.com link loses its parameters, so it has to be a hotel page whichever app was chosen.
  if ((app === "booking" || (url && isBookingLink(url))) && !(url && isBookingHotelPage(url)))
    return { field: "url", problem: "Open the hotel's page on Booking.com and copy the link from there." };
  if (!url) return { field: "url", problem: "Paste a link that starts with https://" };
  if (url.length > MAX_URL) return { field: "url", problem: "That link is too long. Copy a shorter link to the hotel." };
  const hotelName = trimmed(target.hotelName, 100);
  if (!hotelName) return { field: "hotelName", problem: "Type the hotel's name, in 100 characters or fewer." };
  if (!option) return { field: "option", problem: "Type the room, in 80 characters or fewer." };
  const impossible = checkInProblem(checkIn, today) ?? checkOutProblem(checkIn, checkOut);
  if (impossible) return impossible;
  if (!possibleGuests(guests)) return { field: "guests", problem: "Choose from 1 to 12 guests." };
  return { target: { kind: "hotel", app, appName, url, hotelName, checkIn, checkOut, guests, option } };
}
