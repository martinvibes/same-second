import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { App } from "../../src/App";
import proof from "../../src/data/proof.json";

// A copy with no server, whatever this machine's own settings say.
vi.mock("../../src/lib/convex", () => ({ convex: null }));

function openAt(path: string) {
  window.history.pushState({}, "", path);
  render(<App />);
}

function movementAllowed(allowed: boolean) {
  vi.stubGlobal("matchMedia", () => ({
    matches: !allowed,
    addEventListener() {},
    removeEventListener() {},
  }));
}

// jsdom can't draw.
vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("home", () => {
  test("says what the app is and offers two ways in", () => {
    openAt("/");

    screen.getByRole("heading", { level: 1, name: "Same ride. Same second. Who’s paying more?" });
    const start = screen.getByRole("link", { name: "Start a round" });
    const solo = screen.getByRole("link", { name: "I’m on my own" });
    expect(start.getAttribute("href")).toBe("/new");
    expect(solo.getAttribute("href")).toBe("/solo");
    expect(screen.getByRole("link", { name: "Public rounds" }).getAttribute("href")).toBe("/rounds");
  });

  test("takes its numbers from the proof file", () => {
    openAt("/");

    const { items, itemsWithSeveralPrices } = proof.prices;
    screen.getByRole("heading", { name: `${itemsWithSeveralPrices} of ${items} grocery items had more than one price.` });
    expect(document.querySelectorAll(".items i")).toHaveLength(items);
    expect(document.querySelectorAll(".items .several")).toHaveLength(itemsWithSeveralPrices);
  });

  test("the animation can be paused and played", () => {
    movementAllowed(true);
    openAt("/");

    const button = screen.getByRole("button", { name: "Pause the animation" });
    fireEvent.click(button);
    expect(button.getAttribute("aria-label")).toBe("Play the animation");
    fireEvent.click(button);
    expect(button.getAttribute("aria-label")).toBe("Pause the animation");
  });

  test("with reduced motion nothing plays, so there's nothing to pause", () => {
    movementAllowed(false);
    openAt("/");

    expect(screen.queryByRole("button", { name: /the animation/ })).toBeNull();
  });
});

describe("moving between pages", () => {
  test("opens the next page at the top, on its heading, with its own title", () => {
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    openAt("/");
    expect(document.title).toBe("Same Second");
    expect(scrollTo).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("link", { name: "See how we checked" }));

    expect(scrollTo).toHaveBeenCalledWith(0, 0);
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1, name: "Does it work?" }));
    expect(document.title).toBe("Does it work? - Same Second");
  });
});

describe("going back", () => {
  const back = () =>
    act(async () => {
      const done = new Promise((resolve) => window.addEventListener("popstate", resolve, { once: true }));
      window.history.back();
      await done;
    });

  test("keeps the browser's place, and the next link still opens at the top", async () => {
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    openAt("/");
    fireEvent.click(screen.getByRole("link", { name: "See how we checked" }));
    scrollTo.mockClear();
    await back();
    expect(window.location.pathname).toBe("/");
    expect(scrollTo).not.toHaveBeenCalled();

    // Back between two visits to the same page changes nothing on screen.
    fireEvent.click(screen.getByRole("link", { name: "Same Second" }));
    await back();
    fireEvent.click(screen.getByRole("link", { name: "See how we checked" }));
    expect(scrollTo).toHaveBeenCalledWith(0, 0);
  });
});

describe("joining with a code", () => {
  function type(code: string) {
    openAt("/");
    fireEvent.click(screen.getByRole("button", { name: "Join with a code" }));
    expect(document.activeElement).toBe(screen.getByLabelText("4-digit code"));
    fireEvent.change(screen.getByLabelText("4-digit code"), { target: { value: code } });
    fireEvent.click(screen.getByRole("button", { name: "Join" }));
  }

  test("opens the room", () => {
    type("0482");
    expect(window.location.pathname).toBe("/r/0482");
  });

  test("ignores spaces and letters", () => {
    type(" 04 8a2");
    expect(window.location.pathname).toBe("/r/0482");
  });

  test("asks for all four digits", () => {
    type("048");
    expect(window.location.pathname).toBe("/");
    expect(screen.getByRole("alert").textContent).toBe("Type all 4 digits of the code.");
  });
});

describe("parts that aren't built yet", () => {
  test.each(["/solo"])("%s says so and links home", (path) => {
    openAt(path);

    screen.getByRole("heading", { name: "This part isn’t ready yet." });
    const home = screen.getByRole("link", { name: "Go to the home page" });
    expect(home.getAttribute("href")).toBe("/");
  });
});

describe("a copy with no server", () => {
  test.each(["/new", "/r/1234", "/rounds"])("%s says so and links home", (path) => {
    openAt(path);

    screen.getByRole("heading", { level: 1, name: "This copy isn’t connected to its server." });
    expect(screen.getByRole("link", { name: "Go to the home page" }).getAttribute("href")).toBe("/");
  });
});

test("an address with no page has a page that says so", () => {
  openAt("/nowhere/at/all");

  screen.getByRole("heading", { level: 1, name: "There’s no page here." });
  expect(document.title).toBe("Page not found - Same Second");
  expect(screen.getByRole("link", { name: "Go to the home page" }).getAttribute("href")).toBe("/");
});
