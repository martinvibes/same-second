// A tick for each second of the countdown, a tone at GO and one at the flip. Off until someone turns it on.
import { useEffect, useRef, useSyncExternalStore } from "react";
import { useServerNow } from "./serverClock";
import { usePassed } from "./when";

const SLOT = "same-second:sound";
// Pitch, and for how long: one or two notes after each other.
const NOTES = { tick: [[660, 0.05]], go: [[990, 0.4]], flip: [[523, 0.09], [784, 0.35]] } as const;
type Sound = keyof typeof NOTES;

let on = read();
let audio: AudioContext | null = null;
const listeners = new Set<() => void>();

function read(): boolean {
  try {
    return localStorage.getItem(SLOT) === "on";
  } catch {
    return false; // storage is blocked, so it lasts for this visit only
  }
}

function setOn(next: boolean) {
  on = next;
  try {
    if (next) localStorage.setItem(SLOT, "on");
    else localStorage.removeItem(SLOT);
  } catch { /* it still works until the page is closed */ }
  for (const listener of listeners) listener();
  if (next) play("go"); // so they hear what they turned on, and the browser allows sound from here on
}

export function play(sound: Sound) {
  if (!on || typeof AudioContext === "undefined") return;
  audio ??= new AudioContext();
  // Browsers hold sound back until the page has been touched. Then this one is missed, not played late.
  if (audio.state === "suspended") void audio.resume();
  let at = audio.currentTime;
  for (const [pitch, seconds] of NOTES[sound]) {
    const note = audio.createOscillator();
    const volume = audio.createGain();
    note.frequency.value = pitch;
    volume.gain.setValueAtTime(0.15, at);
    volume.gain.exponentialRampToValueAtTime(0.001, at + seconds); // fades, so it doesn't click
    note.connect(volume).connect(audio.destination);
    note.start(at);
    note.stop(at + seconds);
    at += seconds;
  }
}

const listen = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export function useSound() {
  return { on: useSyncExternalStore(listen, () => on), toggle: () => setOn(!on) };
}

/** Plays once as the server's time passes `at`. Never for a moment that had already gone when the page opened. */
export function useSoundAt(at: number | null, sound: Sound) {
  const { ready } = useServerNow();
  const passed = usePassed(at);
  const waiting = useRef(false);
  useEffect(() => {
    if (passed && waiting.current) play(sound);
    waiting.current = ready && at !== null && !passed;
  }, [at, passed, ready, sound]);
}
