import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { App } from "../../src/App";
import { getPlayerKey } from "../../src/lib/identity";
import { Publish } from "../../src/room/Publish";
import type { View } from "../../src/room/Reveal";
import { GO, price, resultOf, ride } from "../madeUp";
import { calls, clearServer, queries } from "./queries";

vi.mock("convex/react", async () => (await import("./queries")).convexReact);
vi.mock("../../src/lib/convex", () => ({ convex: { url: "https://test.invalid" } }));

beforeEach(() => void vi.spyOn(window, "scrollTo").mockImplementation(() => {}));
afterEach(() => {
  cleanup();
  clearServer();
  localStorage.clear();
});
const text = () => document.body.textContent!;

const LINE = { app: "uber", kind: "ride", currency: "NGN", prices: 3, gapPct: 26.5, date: "2031-02-03" };
const WORDS = "26.5% apartUber ride, 3 prices in NGN3 Feb 2031";

describe("/rounds", () => {
  const open = (stats: unknown, latest: unknown) => {
    Object.assign(queries, { "publish:stats": stats, "publish:latest": latest });
    window.history.pushState({}, "", "/rounds");
    render(<App />);
  };
  const numbers = () => [...document.querySelectorAll(".totals div")]
    .map(div => [div.querySelector("dd")!.textContent, div.querySelector("dt")!.textContent]);

  test("with none it says so and offers to start one, with no numbers", () => {
    open({ rounds: 0, withGap: 0, middleGapPct: null }, []);
    screen.getByRole("heading", { level: 1, name: "No public rounds yet" });
    expect(screen.getByRole("link", { name: "Start a round" }).getAttribute("href")).toBe("/new");
    expect(numbers()).toEqual([]);
    expect(text()).not.toMatch(/\d/);
  });

  test("shows the three numbers, then each round on a line", () => {
    open({ rounds: 12, withGap: 7, middleGapPct: 4.2 }, [
      LINE, { ...LINE, app: "booking", kind: "hotel", currency: "EUR", prices: 2, gapPct: 0 },
      { ...LINE, app: "other", gapPct: 0.04 }, { ...LINE, app: "other", kind: "hotel", gapPct: 3 },
    ]);
    screen.getByRole("heading", { level: 1, name: "Public rounds" });
    expect(numbers()).toEqual([
      ["12", "rounds everyone agreed to show"], ["7", "of them had different prices"],
      ["4.2%", "is the middle gap, with equal prices as 0%"],
    ]);
    expect([...document.querySelectorAll(".latest li")].map(li => li.textContent)).toEqual([
      WORDS, "Same priceBooking.com room, 2 prices in EUR3 Feb 2031",
      "Under 0.1% apartRide on another app, 3 prices in NGN3 Feb 2031",
      "3% apartRoom on another site, 3 prices in NGN3 Feb 2031",
    ]);
    expect(document.title).toBe("Public rounds - Same Second");
  });

  test("one round is one round, and a tiny middle gap isn't 0", () => {
    open({ rounds: 1, withGap: 1, middleGapPct: 0.04 }, [{ ...LINE, gapPct: 0.04 }]);
    expect(numbers().map(([number, label]) => `${number} ${label}`)).toEqual([
      "1 round everyone agreed to show", "1 of them had different prices",
      "under 0.1% is the middle gap, with equal prices as 0%",
    ]);
  });

  test("says which rounds aren't counted, with or without any", () => {
    for (const rounds of [0, 1]) {
      open({ rounds, withGap: rounds, middleGapPct: rounds || null }, rounds ? [LINE] : []);
      screen.getByRole("heading", { level: 2, name: "What isn’t counted" });
      for (const left of [/sample hotels/, /typed a price/, /said no/]) expect(text()).toMatch(left);
      cleanup();
    }
  });

  test("before the server answers there are no numbers and no claim that there are none", () => {
    open(undefined, undefined);
    screen.getByRole("heading", { level: 1, name: "Public rounds" });
    expect(text()).not.toContain("No public rounds yet");
    expect(numbers()).toEqual([]);
  });
});

describe("the question under the result", () => {
  const tobi = price("Tobi", 980000);
  const trio = [tobi, price("Ada", 1120000), price("Kemi", 1240000)];
  const asked = { line: LINE, mine: null, waiting: ["Tobi", "Ada", "Kemi"], isPublic: false, replay: null };
  function ask(question: object | null, { me = "Kemi", prices = trio, isSample = false } = {}) {
    queries["publish:question"] = question && { ...asked, ...question };
    const view = { code: "4829", meId: me, isSample, target: ride,
      round: { number: 2, state: "revealed", goAt: GO, result: resultOf(prices) } } as unknown as View;
    return render(<Publish view={view} />);
  }
  const button = (name: string) => screen.getByRole("button", { name });
  const press = (name: string) => act(async () => fireEvent.click(button(name)));

  test("shows exactly the line that would be public, and what isn't in it", () => {
    ask({});
    screen.getByRole("heading", { level: 2, name: "Can we show these numbers in public?" });
    expect(document.querySelector(".would-show")!.textContent).toBe(WORDS);
    expect(text()).toContain("No names, no places and none of the prices.");
    expect(text()).not.toContain("replay");
  });

  test("yes and no are sent for this round, and the answer given is marked", async () => {
    const { rerender } = ask({});
    await press("Yes");
    const seat = { code: "4829", playerKey: getPlayerKey(), number: 2 };
    expect(calls["publish:agree"]).toHaveBeenLastCalledWith({ ...seat, yes: true });
    await press("No");
    expect(calls["publish:agree"]).toHaveBeenLastCalledWith({ ...seat, yes: false });
    rerender(<></>);
    ask({ mine: false, waiting: [] });
    expect([button("Yes"), button("No")].map(b => b.getAttribute("aria-pressed"))).toEqual(["false", "true"]);
    expect(text()).toContain("You can change your answer until the round is public.");
  });

  test("says who hasn't answered, other than you, and never who said no", () => {
    ask({ waiting: ["Tobi", "Kemi"] });
    expect(screen.getByRole("status").textContent).toBe("Still to answer: Tobi. There’s no rush.");
    cleanup();
    ask({ mine: true, waiting: [] });
    expect(screen.getByRole("status").textContent).toBe("Not everyone said yes, so this round stays private.");
    expect(text()).not.toMatch(/Tobi|Ada/);
    cleanup();
    ask({ waiting: ["Kemi"] }); // only you
    expect(screen.getByRole("status").textContent).toBe("");
  });

  test("once public it says so, links there, and asks nothing", () => {
    ask({ mine: true, waiting: [], isPublic: true });
    screen.getByRole("heading", { level: 2, name: "These numbers are public." });
    expect(screen.getByRole("link").getAttribute("href")).toBe("/rounds");
    expect(screen.queryByRole("button")).toBeNull();
  });

  test("a refusal shows by the buttons", async () => {
    ask({});
    calls["publish:agree"]!.mockResolvedValueOnce({ problem: "This round can't be made public." });
    await press("Yes");
    expect(screen.getByRole("alert").textContent).toBe("This round can’t be made public.");
  });

  test("a sample, a typed price, or someone not compared: nothing is asked", () => {
    for (const set of [{ isSample: true }, { prices: [tobi, price("Kemi", 1, { typed: true })] }, { me: "Femi" }]) {
      expect(ask({}, set).container.innerHTML).toBe("");
      cleanup();
    }
    expect(ask(null).container.innerHTML).toBe("");
  });

  test("a room opened for recording is asked about the replay too, apart from the numbers", async () => {
    ask({ isPublic: true, replay: { mine: null, waiting: ["Ada", "Kemi"], isRecorded: false } });
    screen.getByRole("heading", { level: 2, name: "Can we replay this round on our home page?" });
    for (const shown of ["every price", "when it was locked in", "“UberX” on Uber", "Phone 1"]) expect(text()).toContain(shown);
    expect(screen.getByRole("status").textContent).toBe("Still to answer: Ada. There’s no rush.");
    await press("Yes");
    expect(calls["recordings:agree"]).toHaveBeenCalledExactlyOnceWith(
      { code: "4829", playerKey: getPlayerKey(), number: 2, yes: true });
    expect(calls["publish:agree"]).not.toHaveBeenCalled();
    cleanup();
    ask({ isPublic: true, replay: { mine: true, waiting: [], isRecorded: true } });
    screen.getByRole("heading", { level: 2, name: "This round is recorded." });
    expect(screen.queryByRole("button")).toBeNull();
  });
});
