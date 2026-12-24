import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { parsePrice } from "../../shared/money";
import type { Absent, Entry, Target } from "../../shared/types";
import { Reveal, type View } from "../../src/room/Reveal";
import { GO, gone, hotel, price, resultOf, ride } from "../madeUp";

const clock = { ahead: 0, ready: true };
vi.mock("../../src/lib/serverClock", () => ({
  useServerNow: () => ({ now: () => Date.now() - clock.ahead, ready: clock.ready }),
}));

const NOW = GO + 60_000; // on the server
const EARLY = 1_000; // how long before the flip the result arrives

beforeEach(() => {
  clock.ahead = 0;
  clock.ready = true;
  vi.useFakeTimers({ now: NOW });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

const tobi = price("Tobi", 980000);
const ada = price("Ada", 1120000, { typed: true });
const kemi = price("Kemi", 1240000, { labels: ["Mobile-only price"] });
const trio = [tobi, ada, kemi];
const comfort = { seen: { option: "mismatch" as const }, mismatchDetail: { option: "Comfort, but the round is for UberX" } };

type Set = { prices?: Entry[]; absent?: Absent[]; me?: string; host?: string; target?: Target; past?: View["history"];
  pattern?: string | null };

function viewOf({ prices = trio, absent = [], me = "Kemi", host = "Tobi", target = ride, past = [], pattern = null }: Set) {
  const result = resultOf(prices, absent);
  const people = [...prices, ...absent];
  return {
    code: "4829", target, isSample: true, isHost: me === host, meId: me, hostAwaySince: null,
    players: people.map(p => ({ playerId: p.playerId, nickname: p.nickname, device: "phone",
      isHost: p.playerId === host, here: true })),
    round: {
      number: past.length + 1, state: "revealed", goAt: GO, captureEndsAt: GO + 90_000, revealAt: NOW + EARLY,
      playing: true, statuses: people.map(p => ({ playerId: p.playerId, status: "locked" })), mine: null, result,
    },
    history: past, pattern,
  } as unknown as View;
}

const again = vi.fn<() => Promise<unknown>>(async () => ({ goAt: 1 }));
const seat = { code: "4829", playerKey: "x".repeat(32) };
const show = (set: Set = {}, onAgain = again) => render(<Reveal view={viewOf(set)} seat={seat} onAgain={onAgain} />);
const showTurned = async (set: Set = {}, onAgain = again) => {
  const page = show(set, onAgain);
  await pass(EARLY + 50);
  return page;
};
const all = (selector: string) => [...document.querySelectorAll(selector)];
const expectText = (text: string) => expect(screen.getByText(text)).toBeDefined();
const heading = () => screen.getByRole("heading", { level: 1 }).textContent!.trim();

describe("the flip", () => {
  test("until the moment comes, nothing about the result is in the page", async () => {
    const { container } = show({ pattern: "Kemi had the highest price in 3 of 3 rounds",
      past: [1, 2].map(number => ({ number, goAt: 1, kind: "different", gapPct: 9 })) });
    await pass(EARLY - 100);
    expect(container.querySelectorAll(".card .back")).toHaveLength(3);
    expect(heading()).toBe("Every price is locked in.");
    expect(container.textContent).toBe("Every price is locked in.");
    expect(container.innerHTML)
      .not.toMatch(/Tobi|Ada|Kemi|₦|9,?800|11,?200|12,?400|lowest|turned|front|different|highest|typed|Mobile|phone/);
  });

  test("then every card turns in the same render", async () => {
    const { container } = show();
    const seen: number[][] = [];
    new MutationObserver(() => seen.push([all(".front").length, all(".turned .card").length]))
      .observe(container, { subtree: true, childList: true, attributes: true });
    await pass(EARLY + 200);
    expect(seen).toEqual([[3, 3]]);
    expect(all(".price").map(p => p.textContent)).toEqual(["₦9,800", "₦11,200", "₦12,400"]);
  });

  test("it goes by the server's time, not the device's", async () => {
    clock.ahead = 7 * 60_000;
    vi.setSystemTime(NOW + clock.ahead);
    const { container } = show();
    await pass(EARLY - 100);
    expect(container.innerHTML).not.toContain("₦");
    await pass(200);
    expect(all(".front")).toHaveLength(3);
  });

  test("and stays face down while the server's time isn't known", async () => {
    clock.ready = false;
    const { container } = show();
    await pass(EARLY + 5_000);
    expect(heading()).toBe("Every price is locked in.");
    expect(container.innerHTML).not.toContain("₦");
  });

  test("cards that have turned stay turned when the clock is put back a little, until another round", async () => {
    const { rerender } = show();
    const draw = (revealAt: number) => {
      const view = viewOf({});
      rerender(<Reveal view={{ ...view, round: { ...view.round!, revealAt } }} seat={seat} onAgain={again} />);
    };
    await pass(EARLY + 50);
    clock.ahead = 250;
    draw(NOW + EARLY);
    expect(all(".front")).toHaveLength(3);
    expect(heading()).toBe("Book on Tobi’s phone. You save ₦2,600.");
    draw(NOW + 60_000);
    expect(all(".front")).toHaveLength(0);
    await pass(60_000);
    expect(all(".front")).toHaveLength(3);
  });

  test("the sentence is read out once: its region is there before, and empty", async () => {
    show();
    const region = document.querySelector("[aria-live=polite]")!;
    expect(region.textContent).toBe("");
    await pass(EARLY + 50);
    expect(region.isConnected).toBe(true);
    expect(region.textContent!.trim()).toBe("Book on Tobi’s phone. You save ₦2,600.");
    expect(document.body.textContent!.split("Book on Tobi’s phone.")).toHaveLength(2);
  });

  describe("the saving counts up", () => {
    const amount = () => document.querySelector<HTMLElement>(".amount")!;
    const moving = (matches: boolean) => vi.stubGlobal("matchMedia", () => ({
      matches, addEventListener() {}, removeEventListener() {},
    }));

    test("only as drawn: the page holds the whole amount all along", async () => {
      moving(false);
      await showTurned();
      expect(amount().dataset.count).toBe("₦0");
      await pass(700);
      const halfway = parsePrice(amount().dataset.count!)!.amountMinor;
      expect(halfway).toBeGreaterThan(0);
      expect(halfway).toBeLessThan(260000);
      expect(amount().textContent).toBe("₦2,600");
      await pass(1_000);
      expect(amount().dataset.count).toBeUndefined();
      expect(heading()).toBe("Book on Tobi’s phone. You save ₦2,600.");
    });

    test("not for someone who wants less movement, or who opens it later", async () => {
      moving(true);
      await showTurned();
      expect(amount().dataset.count).toBeUndefined();
      cleanup();
      moving(false);
      vi.setSystemTime(NOW + EARLY + 5_000);
      show();
      await pass(20);
      expect(heading()).toBe("Book on Tobi’s phone. You save ₦2,600.");
      expect(amount().dataset.count).toBeUndefined();
    });
  });

  test("a round nobody sent a price in has no cards", async () => {
    show({ prices: [], absent: [gone("Tobi", "missing"), gone("Kemi", "missing")] });
    expect(heading()).toBe("Time’s up.");
    await pass(EARLY + 50);
    expect(all(".card")).toHaveLength(0);
    expect(heading()).toBe("Not enough prices to compare.");
    expectText("You and Tobi didn’t send a price.");
  });
});

describe("the cards", () => {
  const cards = () => all(".card").map(c => [...c.querySelectorAll(".front > *")].map(e => e.textContent));

  test("the lowest stands out, the others say how much more", async () => {
    await showTurned();
    expect(cards()).toEqual([
      ["₦9,800", "Tobi", "phone"], ["₦11,200", "Ada", "₦1,400 more, 14%", "typed by hand"],
      ["₦12,400", "Kemi", "₦2,600 more, 27%", "Mobile-only price"],
    ]);
    expect(all(".lowest .who").map(e => e.textContent)).toEqual(["Tobi"]);
  });
  test("a name too long for its card is still there in full, for a screen reader", async () => {
    const name = "Oluwadamilola-Graces"; // 20 letters, the longest there can be
    await showTurned({ prices: [tobi, price(name, 1240000)] });
    expect(cards()[1]![1]).toBe(name);
  });
  test("a laptop is always named", async () => {
    await showTurned({ prices: [tobi, price("Kemi", 1240000, { device: "laptop" })] });
    expect(cards()[1]).toEqual(["₦12,400", "Kemi", "₦2,600 more, 27%", "laptop"]);
  });
  test("with the same price, none does", async () => {
    await showTurned({ prices: [tobi, price("Kemi", 980000)] });
    expect(heading()).toBe("Everyone got the same price.");
    expect(all(".lowest")).toHaveLength(0);
    expect(document.body.textContent).not.toContain("more");
  });
  test.each([[1, "two"], [2, "two"], [3, ""], [4, "four"], [5, "many"], [12, "many"]])("%i cards are sized %j", (count, size) => {
    show({ prices: Array.from({ length: count }, (_, i) => price(`P${i}`, 100 + i)) });
    expect(all(".card")).toHaveLength(count);
    expect(document.querySelector(".cards")!.className).toBe(`cards ${size}`.trim());
  });
});

describe("below the cards", () => {
  const list = (name: string) => within(screen.getByRole("heading", { name }).closest("section")!);
  const rows = (name: string) => list(name).getAllByRole("listitem").map(li => li.textContent);

  test("what was compared, then who was left out", async () => {
    await showTurned({ prices: [...trio, price("Femi", 1, comfort)], absent: [gone("Bola", "late")] });
    expect(rows("What we compared")).toEqual([
      "Same routeLekki Phase 1 to Airport", "Same ride typeUberX", "Same momentThe clocks say 8:14.",
      "Femi: Comfort, but the round is for UberX.", "Bola sent a screenshot too late.",
    ]);
  });
  test("a label too long for its card is written out", async () => {
    await showTurned({ prices: [tobi, price("Kemi", 1240000, { labels: ["Fares are higher than usual now"] })] });
    expect(rows("What we compared").at(-1)).toBe("Kemi’s screen said “Fares are higher than usual now”.");
  });
  test("a tick only for what every screen showed", async () => {
    const onWord = { seen: { ...tobi.seen, place: "word" as const } };
    await showTurned({ prices: [tobi, price("Kemi", 1240000, onWord)] });
    const [route, type] = list("What we compared").getAllByRole("listitem");
    expect(route!.textContent).toContain("on their word");
    expect(route!.className).not.toBe(type!.className);
  });

  test("when nothing can be compared, the reasons come under the sentence and nothing else is shown", async () => {
    await showTurned({ prices: [tobi, price("Kemi", 1240000, comfort)] });
    expect(heading()).toBe("We can’t compare these.");
    expectText("Yours: Comfort, but the round is for UberX.");
    expect(all(".sheet, .lowest")).toHaveLength(0);
    expect(screen.queryByRole("button", { name: "Share result" })).toBeNull();
  });

  const past: View["history"] = [
    { number: 1, goAt: 1, kind: "different", gapPct: 26.5 }, { number: 2, goAt: 2, kind: "same", gapPct: 0 },
  ];
  test("earlier rounds, from the third on", async () => {
    await showTurned({ past, pattern: "Kemi had the highest price in 2 of 3 rounds" });
    expectText("Kemi had the highest price in 2 of 3 rounds.");
    expect(rows("Earlier rounds")).toEqual(["Round 2: same price", "Round 1: 26.5% apart"]);
    cleanup();
    await showTurned({ past: past.slice(0, 1) });
    expect(screen.queryByText(/Earlier rounds|Round 1/)).toBeNull();
  });
});

describe("splitting the fare", () => {
  const more = () => fireEvent.click(screen.getByRole("button", { name: "More riders" }));
  const fewer = () => fireEvent.click(screen.getByRole("button", { name: "Fewer riders" }));
  const riders = () => Number(document.querySelector(".stepper")!.textContent!.match(/\d+/)![0]);

  test("starts at the number of players, between 2 and 8", async () => {
    await showTurned();
    expect(riders()).toBe(3);
    expectText("3 riders, so each person sends Tobi ₦3,267.");
    cleanup();
    await showTurned({ prices: Array.from({ length: 12 }, (_, i) => price(`P${i}`, 1000000 + i)) });
    expect(riders()).toBe(8);
  });
  test("2 and 8 are the ends", async () => {
    await showTurned();
    for (let i = 0; i < 9; i++) more();
    expect(riders()).toBe(8);
    for (let i = 0; i < 9; i++) fewer();
    expect(riders()).toBe(2);
  });

  test.each([["₦", 980000, "NGN"], ["US$", 123457, "USD"]])("the shares in %s add up to the fare", async (_, fare, currency) => {
    await showTurned({ prices: [price("Tobi", fare, { currency }), price("Kemi", fare * 2, { currency })] });
    for (let count = 2; count <= 8; count++) {
      expect(riders()).toBe(count);
      const text = screen.getByRole("heading", { name: "Split the fare" }).closest("section")!.textContent!;
      const amount = (pattern: RegExp) => parsePrice(pattern.exec(text)![1]!)!.amountMinor;
      const each = amount(/sends Tobi (\S+)\./);
      const rest = text.includes("rest") ? amount(/pays the rest, (\S+)\./) : each;
      expect(each * (count - 1) + rest).toBe(fare);
      more();
    }
  });

  test("the person with the lowest price is sent the money", async () => {
    await showTurned({ me: "Tobi" });
    expectText("3 riders, so each person sends you ₦3,267.");
  });
  test("with the same price or a shared lowest one, whoever books is", async () => {
    await showTurned({ prices: [tobi, price("Kemi", 980000)], me: "Tobi" });
    expectText("2 riders, so the other person sends whoever books ₦4,900.");
    cleanup();
    await showTurned({ prices: [tobi, price("Ada", 980000), kemi] });
    expectText("3 riders, so each person sends whoever books ₦3,267.");
  });
  test("a fare too small to share says so", async () => {
    await showTurned({ prices: [price("Tobi", 500), price("Kemi", 600)] });
    for (let i = 0; i < 6; i++) more();
    expectText("This fare is too small to split 8 ways.");
  });
  test("a hotel room isn't split", async () => {
    await showTurned({ target: hotel });
    expectText("Same hotel");
    expect(screen.queryByText("Split the fare")).toBeNull();
  });
});

describe("what next", () => {
  test("only the host can run it again; the others see whom they wait for", async () => {
    await showTurned({ me: "Kemi" });
    expect(screen.queryByRole("button", { name: "Run it again" })).toBeNull();
    expectText("Waiting for Tobi to run it again.");
    cleanup();
    await showTurned({ me: "Tobi" });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Run it again" })));
    expect(again).toHaveBeenCalledTimes(1);
  });
  test("a refusal and a dropped call each say so, and the button works again", async () => {
    const answers = [async () => ({ problem: "You can't start yet." }), () => Promise.reject(new Error("x")), again];
    const onAgain = vi.fn<() => Promise<unknown>>(() => answers.shift()!());
    await showTurned({ me: "Tobi" }, onAgain);
    const press = () => act(async () => fireEvent.click(screen.getByRole("button", { name: "Run it again" })));
    await press();
    expectText("You can’t start yet.");
    await press();
    expectText("That didn’t go through. Try again.");
    await press();
    expect(onAgain).toHaveBeenCalledTimes(3);
    expect(screen.queryByRole("alert")?.textContent ?? "").toBe("");
  });

  const press = () => act(async () => fireEvent.click(screen.getByRole("button", { name: "Share result" })));
  const line = /^Same ride on Uber: ₦9,800, ₦11,200 and ₦12,400\. /;
  const copy = vi.fn<(text: string) => Promise<void>>(async () => {});
  const withNavigator = (parts: object) => {
    copy.mockClear();
    vi.stubGlobal("navigator", { userAgent: "test", clipboard: { writeText: copy }, ...parts });
  };
  test("sharing uses the share sheet when there is one", async () => {
    const share = vi.fn<(data: ShareData) => Promise<void>>(async () => {});
    withNavigator({ share });
    await showTurned();
    await press();
    expect(share.mock.calls[0]![0].text).toMatch(line);
    expect(copy).not.toHaveBeenCalled();
  });
  test("closing the share sheet does nothing more", async () => {
    withNavigator({ share: () => Promise.reject(new DOMException("closed", "AbortError")) });
    await showTurned();
    await press();
    expect(copy).not.toHaveBeenCalled();
  });
  test("without one, or when it fails, the line is copied", async () => {
    for (const parts of [{}, { share: () => Promise.reject(new Error("not allowed")) }]) {
      withNavigator(parts);
      await showTurned();
      await press();
      expect(copy.mock.calls[0]![0]).toMatch(line);
      expectText("Copied.");
      cleanup();
    }
  });
  test("and it says so when that fails too", async () => {
    withNavigator({ clipboard: { writeText: () => Promise.reject(new Error("no")) } });
    await showTurned();
    await press();
    expectText("That didn’t copy. Try again.");
  });
});
