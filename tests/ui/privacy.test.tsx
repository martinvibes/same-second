import { act, cleanup, render, renderHook, screen } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { MODEL_COMPANY } from "../../shared/readerModel";
import { App } from "../../src/App";
import { getPlayerKey, rememberNickname } from "../../src/lib/identity";
import { useSound } from "../../src/lib/sound";

vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

function openAt(path: string) {
  window.history.pushState({}, "", path);
  render(<App />);
}
const text = () => document.querySelector("main")!.textContent;

describe("the privacy page", () => {
  test("has its title and heading", () => {
    openAt("/privacy");
    screen.getByRole("heading", { level: 1, name: "Privacy" });
    expect(document.title).toBe("Privacy - Same Second");
  });

  test("starts with three short lines that say the most important things", () => {
    openAt("/privacy");
    const short = screen.getByRole("heading", { level: 1 }).nextElementSibling!;
    const lines = [...short.querySelectorAll("li")].map(line => line.textContent!);
    expect(lines).toEqual([
      "Nobody else in the room ever sees your screenshot.",
      `An AI made by ${MODEL_COMPANY} reads it. We delete it 1 hour after the round.`,
      "No sign-up, no trackers. The room goes after about a day.",
    ]);
    for (const line of lines) expect(line.length).toBeLessThanOrEqual(80);
  });

  test("says what's taken, who sees it, who reads it and when it goes", () => {
    openAt("/privacy");
    for (const said of [
      "No sign-up, no email",
      "Nobody else in your room ever sees your screenshot.",
      `an AI made by ${MODEL_COMPANY}`,
      "only to providers that promise not to keep it",
      "Our pages reach you through Vercel, so it sees your network address and which page you opened.",
      "Your screenshot and your price don’t pass through it.",
      "Your screenshot, and the full reading of it, are deleted 1 hour after the round.",
      "If you try the reader without a room, the picture is deleted once it’s read, and the text within an hour.",
      "The price you confirmed, the notes shown beside it, and a few words from your screen",
      "go when it does, about 24 hours after it was",
      "everyone sees what differed, in the words on your screen",
      "everyone sees why",
      "what the host typed as the thing to look up, pickup and drop-off included",
      "if you turn sound on",
      "25 hours",
      "We set no cookies",
      "stay with the room, as do the time you confirmed and any yes or no to showing the round.",
      "If everyone we compared says yes, the public rounds page shows the round’s app, ride or hotel, currency, number of prices, gap and date.",
      "If everyone says yes to a replay, our home page shows each price, when it was locked in, whether on a phone or a laptop, the app, option, result and date, and how many others played.",
      "Neither has names or places, and both stay when the room goes.",
    ]) expect(text()).toContain(said);
  });

  test("says what's sent when something breaks only if this build sends it", () => {
    vi.stubEnv("VITE_SENTRY_DSN", "");
    openAt("/privacy");
    expect(text()).not.toMatch(/Sentry|report/);
    cleanup();
    vi.stubEnv("VITE_SENTRY_DSN", "https://k@o1.ingest.sentry.io/1");
    openAt("/privacy");
    screen.getByRole("heading", { level: 2, name: "If something breaks" });
    for (const said of [
      "If the app breaks, your browser tells Sentry, a company that collects error reports, what kind of error it was, where "
        + "in our code and when, the app’s version, your browser and its version, and which page you were on.",
      "When a screenshot has been read, it also sends how long that took.",
      "It never sends your name, a price, your screenshot or the room’s code, and we ask Sentry not to note your network address.",
    ]) expect(text()).toContain(said);
    expect(text()).not.toMatch(/'/);
  });

  test("uses curly apostrophes and claims nothing the code doesn't do", () => {
    openAt("/privacy");
    expect(text()).not.toMatch(/'|encrypt|anonym/i);
  });

  test("is linked from the home page", () => {
    openAt("/");
    expect(screen.getByRole("link", { name: "Privacy" }).getAttribute("href")).toBe("/privacy");
  });
});

// What the page says the browser keeps.
describe("the browser", () => {
  test("keeps only the random key, the nickname and the choice of sound", () => {
    localStorage.clear();
    getPlayerKey();
    rememberNickname("Sam");
    expect(Object.keys(localStorage).sort()).toEqual(["same-second:key", "same-second:name"]);
    const sound = renderHook(useSound);
    act(() => sound.result.current.toggle());
    expect(Object.keys(localStorage).sort()).toEqual(["same-second:key", "same-second:name", "same-second:sound"]);
    act(() => sound.result.current.toggle());
    expect(localStorage.getItem("same-second:sound")).toBeNull();
    expect(document.cookie).toBe("");
  });

  test("is written to nowhere else in the app", () => {
    const files = import.meta.glob("../../src/**/*.{ts,tsx}", { query: "?raw", import: "default", eager: true });
    const writers = Object.entries(files)
      .filter(([, source]) => /localStorage|sessionStorage|document\.cookie|indexedDB/.test(source as string))
      .map(([path]) => path);
    expect(writers.sort()).toEqual(["../../src/lib/identity.ts", "../../src/lib/sound.ts"]);
  });
});
