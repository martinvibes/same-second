import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";
import { App } from "../../src/App";

function openAt(path: string) {
  window.history.pushState({}, "", path);
  render(<App />);
}

afterEach(cleanup);

describe("home", () => {
  test("says what the app is and offers two ways in", () => {
    openAt("/");

    screen.getByRole("heading", {
      name: "Same ride. Same second. Who's paying more?",
    });
    const start = screen.getByRole("link", { name: "Start a round" });
    const solo = screen.getByRole("link", { name: "I'm on my own" });
    expect(start.getAttribute("href")).toBe("/new");
    expect(solo.getAttribute("href")).toBe("/solo");
  });

  test("links nowhere else", () => {
    openAt("/");

    const targets = screen
      .getAllByRole("link")
      .map((link) => link.getAttribute("href"));
    expect(targets).toEqual(["/new", "/solo"]);
  });
});

describe("parts that aren't built yet", () => {
  test.each(["/new", "/solo", "/r/1234", "/proof", "/rounds", "/privacy"])(
    "%s says so and links home",
    (path) => {
      openAt(path);

      screen.getByRole("heading", { name: "This part isn't ready yet." });
      const home = screen.getByRole("link", { name: "Go to the home page" });
      expect(home.getAttribute("href")).toBe("/");
    },
  );
});
