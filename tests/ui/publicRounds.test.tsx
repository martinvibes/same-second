import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { App } from "../../src/App";
import { getPlayerKey } from "../../src/lib/identity";
import { reportError } from "../../src/lib/sentry";
import { Publish } from "../../src/room/Publish";
import { Reveal, type View } from "../../src/room/Reveal";
import { gone, GO, price, resultOf, ride } from "../madeUp";
import { calls, clearServer, queries } from "./queries";

vi.mock("convex/react", async () => (await import("./queries")).convexReact);
vi.mock("../../src/lib/convex", () => ({ convex: { url: "https://test.invalid" } }));
vi.mock("../../src/lib/sentry", () => ({ reportError: vi.fn<() => void>() }));
vi.mock("../../src/lib/serverClock", () => ({ useServerNow: () => ({ now: () => Date.now(), ready: true }) }));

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
      ["12", "rounds, each with a yes from everyone compared"], ["7", "of them had different prices"],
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
      "1 round, with a yes from everyone compared", "1 of them had different prices",
      "under 0.1% is the middle gap, with equal prices as 0%",
    ]);
  });

  test("says which rounds aren't counted, with or without any", () => {
    for (const rounds of [0, 1]) {
      open({ rounds, withGap: rounds, middleGapPct: rounds || null }, rounds ? [LINE] : []);
      screen.getByRole("heading", { level: 2, name: "What isn’t counted" });
      expect([...document.querySelectorAll("main > ul:last-of-type li")].map(li => li.textContent)).toEqual([
        "Rounds on our sample hotels.",
        "Rounds where a price we compared was typed, or relied on something its screenshot didn’t show.",
        "Rounds where someone we compared said no, didn’t answer before the next round, or was removed from the room first.",
      ]);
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
  const open = { mine: null, waiting: ["Tobi", "Ada", "Kemi"], allYes: false };
  const asked = { line: LINE, ...open, isPublic: false, someoneRemoved: false, replay: null };
  function ask(question: object | null, { me = "Kemi", prices = trio, isSample = false, absent = [] as string[] } = {}) {
    queries["publish:question"] = question && { ...asked, ...question };
    const view = { code: "4829", meId: me, isSample, target: ride,
      round: { number: 2, state: "revealed", goAt: GO,
        result: resultOf(prices, absent.map(name => gone(name, "missing"))) } } as unknown as View;
    const page = render(<Publish view={view} />);
    const again = (next: object) => {
      queries["publish:question"] = { ...asked, ...next };
      page.rerender(<Publish view={{ ...view }} />);
    };
    return { ...page, again };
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
    expect(text()).toContain("You can change your answer until the round is public or the next one starts.");
  });

  test("says who hasn't answered, other than you, and never who said no", () => {
    ask({ waiting: ["Tobi", "Kemi"] });
    expect(screen.getByRole("status").textContent).toBe("Still to answer: Tobi. There’s no rush.");
    cleanup();
    ask({ mine: true, waiting: [] });
    expect(screen.getByRole("status").textContent)
      .toBe("Not everyone said yes, so this won’t go on the public rounds page.");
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
    calls["publish:agree"]!.mockResolvedValueOnce({ problem: "This round can't be shown outside the room." });
    await press("Yes");
    expect(screen.getByRole("alert").textContent).toBe("This round can’t be shown outside the room.");
  });

  test("a sample, a typed price, or someone not compared: nothing is asked", () => {
    for (const set of [{ isSample: true }, { prices: [tobi, price("Kemi", 1, { typed: true })] }, { me: "Femi" }]) {
      expect(ask({}, set).container.innerHTML).toBe("");
      cleanup();
    }
    expect(ask(null).container.innerHTML).toBe("");
  });

  test("if the question can't be had, the result is still there, and it's reported", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    queries["publish:question"] = new Error("made up");
    const people = trio.map(({ playerId, nickname }) => ({ playerId, nickname, isHost: nickname === "Tobi" }));
    const view = {
      code: "4829", meId: "Kemi", isHost: false, isSample: false, target: ride, players: people, pattern: null,
      history: [1, 2].map(number => ({ number, goAt: GO, kind: "same", gapPct: 0 })),
      round: { number: 3, state: "revealed", goAt: GO, revealAt: Date.now() - 1000, statuses: people, result: resultOf(trio) },
    } as unknown as View;
    render(<Reveal view={view} onAgain={async () => ({})} />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("Tobi");
    for (const shown of ["₦9,800", "₦11,200", "₦12,400", "What we compared", "Split the fare", "Earlier rounds"]) {
      expect(text()).toContain(shown);
    }
    expect(text()).not.toMatch(/in public|stopped working/);
    expect(reportError).toHaveBeenCalledOnce();
  });

  test("a room opened for recording is asked about the replay too, apart from the numbers", async () => {
    ask({ isPublic: true, replay: { ...open, waiting: ["Ada", "Kemi"], isRecorded: false } });
    screen.getByRole("heading", { level: 2, name: "Can we replay this round on our home page?" });
    for (const shown of ["every price", "when it was locked in", "“UberX” on Uber", "Phone 1"]) expect(text()).toContain(shown);
    expect(screen.getByRole("status").textContent).toBe("Still to answer: Ada. There’s no rush.");
    await press("Yes");
    expect(calls["recordings:agree"]).toHaveBeenCalledExactlyOnceWith(
      { code: "4829", playerKey: getPlayerKey(), number: 2, yes: true });
    expect(calls["publish:agree"]).not.toHaveBeenCalled();
    cleanup();
    ask({ isPublic: true, replay: { mine: true, waiting: [], allYes: true, isRecorded: true } });
    screen.getByRole("heading", { level: 2, name: "This round is recorded." });
    expect(screen.queryByRole("button")).toBeNull();
  });

  test("a replay everyone said yes to waits to be recorded, and one with a no isn't", () => {
    const replay = { mine: true, waiting: [], isRecorded: false };
    ask({ isPublic: true, replay: { ...replay, allYes: true } });
    expect(screen.getByRole("status").textContent).toBe("Everyone said yes. We can record this round now.");
    expect(text()).toContain("You can change your answer until the round is recorded or the next one starts.");
    cleanup();
    ask({ isPublic: true, replay: { ...replay, allYes: false } });
    expect(screen.getByRole("status").textContent).toBe("Not everyone said yes, so our home page won’t replay this round.");
    expect(text()).not.toMatch(/Tobi|Ada|private/);
  });

  test("the replay's question says what it would say of people who weren't compared", () => {
    const replay = { ...open, isRecorded: false };
    ask({ replay });
    expect(text()).not.toMatch(/compared/);
    cleanup();
    ask({ replay }, { absent: ["Femi"] });
    expect(text()).toContain("It would also say that 1 more person played and wasn’t compared.");
    cleanup();
    ask({ replay }, { absent: ["Femi", "Bola"] });
    expect(text()).toContain("It would also say that 2 more people played and weren’t compared.");
  });

  test("once someone we compared is removed nothing more is asked, and what's public is still said to be", () => {
    const replay = { ...open, isRecorded: false };
    ask({ someoneRemoved: true, replay });
    screen.getByRole("heading", { level: 2, name: "This round stays in the room." });
    expect(text()).toContain("Someone we compared was removed, so it can’t be shown anywhere else.");
    expect(screen.queryByRole("button")).toBeNull();
    cleanup();
    ask({ someoneRemoved: true, isPublic: true, replay });
    expect(screen.getAllByRole("heading").map(h => h.textContent)).toEqual(["These numbers are public."]);
    cleanup();
    ask({ someoneRemoved: true, replay: { ...replay, isRecorded: true } });
    expect(screen.getAllByRole("heading").map(h => h.textContent)).toEqual(["This round is recorded."]);
  });

  test("whoever gives the last yes lands on the words that take the buttons' place, and nobody else is moved", () => {
    const before = ask({ replay: { ...open, isRecorded: false } });
    const [numbers] = screen.getAllByRole("button", { name: "Yes" });
    numbers!.focus();
    before.again({ isPublic: true, replay: { ...open, isRecorded: false } });
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "These numbers are public." }));
    button("Yes").focus();
    before.again({ isPublic: true, replay: { ...open, isRecorded: true } });
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "This round is recorded." }));
    cleanup();
    const both = ask({ replay: { ...open, isRecorded: false } }); // both questions go at once
    screen.getAllByRole("button", { name: "Yes" })[0]!.focus();
    both.again({ someoneRemoved: true, replay: { ...open, isRecorded: false } });
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "This round stays in the room." }));
    cleanup();
    ask({}).again({ isPublic: true });
    screen.getByRole("heading", { name: "These numbers are public." });
    expect(document.activeElement).toBe(document.body);
    cleanup();
    ask({ isPublic: true }); // and not on the way in
    expect(document.activeElement).toBe(document.body);
  });
});
