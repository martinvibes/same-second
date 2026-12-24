// Limits and allowances, in one place.
import { HOUR, MINUTE } from "@convex-dev/rate-limiter";

export * from "../shared/times";
export * from "./buckets";
export * from "./lifetimes";

export const READ_TIMEOUT_MS = 20_000; // one try at one screenshot
export const UNKNOWN_COST_USD = 0.02; // counted when the gateway reports no cost

export { MAX_PLAYERS } from "../shared/room";
export const MAX_EVER = 60; // people a room ever takes, those the host removed included
export const JOIN_WINDOW_MS = 2 * HOUR; // after this, no new people
export const LAST_START_MS = 5 * MINUTE; // before a room closes: longer than any round, so none is deleted while it runs

export const CAPTURE_MS = 90_000; // from GO, to pick a picture or type
export const CONFIRM_MS = 45_000; // after a reading, though never ending before capture closes
export const HARD_STOP_MS = 80_000; // after capture closes, everything still open is put out
export const REVEAL_DELAY_MS = 1_500; // so every screen flips together
export const MAX_ROUNDS = 50;
export const MAX_TEXT = 80; // anything typed about a price

export const MAX_PICTURE_BYTES = 2 * 1024 * 1024;
export const DAILY_SPEND_MICROS = 5_000_000; // $5 of AI a day, in millionths of a dollar
export const RESERVED_MICROS = 20_000; // held for a try until its real cost is known

export const SLOW_DOWN = { problem: "Slow down. Try again in a moment." };
export const TOO_MANY = { problem: "Too many tries. Wait a minute and try again." };
export const TOO_MANY_ROOMS = { problem: "Too many rooms opened. Try again in a few minutes." };
export const TOO_MANY_PUBLIC = { problem: "Too many rounds went public today, so this one stays private for now." };
export const TOO_MANY_PICTURES = { problem: "Too many pictures came from your network. Type the price instead." };
export const TOO_MANY_DEMOS = { problem: "Too many screenshots for now. Try again in a few minutes." };
