import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { MODEL_COMPANY } from "../../shared/readerModel";
import { App } from "../../src/App";
import { getPlayerKey, rememberNickname } from "../../src/lib/identity";

vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
afterEach(cleanup);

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

  test("says what's taken, who sees it, who reads it and when it goes", () => {
    openAt("/privacy");
    for (const said of [
      "No sign-up, no email",
      "Nobody else in your room ever sees your screenshot.",
      `an AI made by ${MODEL_COMPANY}`,
      "only to providers that promise not to keep it",
      "1 hour after the round",
      "24 hours after the room was opened",
      "25 hours",
      "We set no cookies",
    ]) expect(text()).toContain(said);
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
  test("keeps only the random key and the nickname", () => {
    localStorage.clear();
    getPlayerKey();
    rememberNickname("Sam");
    expect(Object.keys(localStorage).sort()).toEqual(["same-second:key", "same-second:name"]);
    expect(document.cookie).toBe("");
  });

  test("is written to nowhere else in the app", () => {
    const files = import.meta.glob("../../src/**/*.{ts,tsx}", { query: "?raw", import: "default", eager: true });
    const writers = Object.entries(files)
      .filter(([, source]) => /localStorage|sessionStorage|document\.cookie|indexedDB/.test(source as string))
      .map(([path]) => path);
    expect(writers).toEqual(["../../src/lib/identity.ts"]);
  });
});
