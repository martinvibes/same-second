import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { App } from "../../src/App";

// Made-up totals, so a number typed into the page would show up as wrong.
const made = vi.hoisted(() => ({
  prices: {
    checkedOn: "2031-02-03", source: "https://example.org/data", commit: "abc", items: 40,
    itemsWithSeveralPrices: 10, averageGapPct: 7.7, largestGapPct: 9.9, unreadableCells: 0, minPrices: 6,
    published: {
      checkedOn: "2031-02-01", checkedAt: "https://example.org/notes", article: "https://example.org/article",
      testedFrom: "2029-05-06", severalPricesPct: 31, averageGapPct: 8, largestGapPct: 12, entriesLeftOut: 4,
    },
  },
  reader: null,
}));
vi.mock("../../src/data/proof.json", () => ({ default: made }));

beforeEach(() => {
  made.prices.unreadableCells = 0;
  window.history.pushState({}, "", "/proof");
});
afterEach(cleanup);

const text = () => document.body.textContent;
const row = (name: RegExp) =>
  within(screen.getByRole("rowheader", { name }).closest("tr")!).getAllByRole("cell").map(c => c.textContent);

describe("the proof page", () => {
  test("has its heading and three sections", () => {
    render(<App />);
    screen.getByRole("heading", { level: 1, name: "Does it work?" });
    expect(screen.getAllByRole("heading", { level: 2 }).map(h => h.textContent)).toEqual([
      "Our price check, on real published prices", "Reading screenshots", "What we can’t tell you",
    ]);
  });

  test("puts our numbers beside the published ones, all from proof.json", () => {
    render(<App />);
    expect(screen.getAllByRole("columnheader").map(h => h.textContent)).toEqual(["Measure", "Our check", "Published"]);
    expect(row(/^Items with more than one price/)).toEqual(["25% (10\u00a0of\u00a040)", "31%"]);
    expect(row(/Average gap/)).toEqual(["7.7%", "8%"]);
    expect(row(/Largest gap/)).toEqual(["9.9%", "12%"]);
    expect(text()).toContain("3 February 2031");
  });

  test("says we don't know why the numbers differ, and offers two possible reasons", () => {
    render(<App />);
    expect(text()).toContain("Our average gap is 7.7% and theirs is 8%, and we don’t know for certain why.");
    expect(text()).toContain(
      "Consumer Reports left 4 people’s entries out of the public files so that nobody can be identified, "
        + "which could be one reason.",
    );
    expect(text()).toContain("Another could be how we count: we only count an item if at least 6 prices");
  });

  test.each([0, 17])("uses curly apostrophes throughout, with %i prices it couldn't read", unreadable => {
    made.prices.unreadableCells = unreadable;
    render(<App />);
    expect(document.querySelector("main")!.textContent).not.toContain("'");
  });

  test("says whether every price could be read", () => {
    render(<App />);
    expect(text()).toContain("Our code could read every price in the files.");
    cleanup();
    made.prices.unreadableCells = 17;
    render(<App />);
    expect(text()).toContain("Price entries our code couldn’t read, and left out: 17.");
  });

  test("links the article and the data", () => {
    render(<App />);
    const link = (name: RegExp) => screen.getByRole("link", { name }).getAttribute("href");
    expect(link(/article/)).toBe("https://example.org/article");
    expect(link(/data they released/)).toBe("https://example.org/data");
    expect(link(/notes with their numbers/)).toBe("https://example.org/notes");
    expect(link(/home page/)).toBe("/");
  });

  test("credits all three groups, says when, and that none is involved", () => {
    render(<App />);
    expect(text()).toContain(
      "a May 2029 study of the grocery shopping app Instacart by Consumer Reports, Groundwork Collaborative "
        + "and More Perfect Union.",
    );
    expect(text()).toContain("None of those three groups is involved in this app.");
  });

  test("says the screenshot reader hasn't been measured, and what stays unknown", () => {
    render(<App />);
    screen.getByText("We haven’t measured this yet. The results will go here once we’ve run it on real screenshots.");
    const unknown = screen.getAllByRole("listitem").map(li => li.textContent);
    expect(unknown).toEqual([
      "Why two people were shown different prices.",
      "Whether it will happen again.",
      "Whether a screenshot was edited.",
    ]);
  });
});
