// Who this browser is, without an account.
import { visibleText } from "../../shared/text";

const KEY_SLOT = "same-second:key";
const NAME_SLOT = "same-second:name";

// What storage wouldn't take, held for this visit.
const unsaved = new Map<string, string>();

function read(slot: string): string {
  const held = unsaved.get(slot);
  if (held !== undefined) return held;
  try {
    return localStorage.getItem(slot) ?? "";
  } catch {
    return "";
  }
}

function write(slot: string, value: string) {
  try {
    localStorage.setItem(slot, value);
    unsaved.delete(slot);
  } catch {
    unsaved.set(slot, value);
  }
}

// The secret for every room. The server takes only 64 lowercase hex characters.
export function getPlayerKey(): string {
  const kept = read(KEY_SLOT);
  if (/^[0-9a-f]{64}$/.test(kept)) return kept;
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const key = Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
  write(KEY_SLOT, key);
  return key;
}

export function getNickname(): string {
  const name = read(NAME_SLOT);
  return visibleText(name) ? name : "";
}

export function rememberNickname(name: string) {
  if (visibleText(name)) write(NAME_SLOT, name);
}

// Phones and tablets say so in the user agent, except iPads, which claim to be Macs: a "Mac" with touch points is one.
export function deviceKind(): "phone" | "laptop" {
  const { userAgent, maxTouchPoints } = navigator;
  const handheld = /Android|iPhone|iPad|iPod|Mobile/.test(userAgent) || (userAgent.includes("Macintosh") && maxTouchPoints > 1);
  return handheld ? "phone" : "laptop";
}

// Minutes east of UTC. JavaScript counts west.
export function tzOffsetMin(): number {
  return 0 - new Date().getTimezoneOffset();
}
