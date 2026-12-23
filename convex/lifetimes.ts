// How long things are kept. /privacy promises these: change them and that page together.
import { DAY, HOUR, MINUTE } from "@convex-dev/rate-limiter";

export const ROOM_LIFE_MS = DAY;
export const PICTURE_LIFE_MS = HOUR; // after its round ended
export const DEMO_LIFE_MS = HOUR; // a screenshot sent without a room, and what was read from it
export const UNCLAIMED_MS = 50 * MINUTE; // an upload nobody claimed: with the sweep, gone within the hour
export const LIMIT_LIFE_MS = 25 * HOUR; // rate-limit counts: the longest window is a day
