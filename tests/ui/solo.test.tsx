// One person with two devices, and the reader on its own. Every hotel and price in here is made up.
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { getFunctionName, type FunctionReference } from "convex/server";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { App } from "../../src/App";
import { MODEL_COMPANY } from "../../shared/readerModel";
import type { RawReading } from "../../shared/types";
import { getPlayerKey } from "../../src/lib/identity";
import { ImageProblem, shrinkImage } from "../../src/lib/image";
import { Reveal, type View } from "../../src/room/Reveal";
import { GO, gone, hotel, price, resultOf, ride } from "../madeUp";
import { answered, answers, pass, posted, resetServer, settle } from "./room";

/** What each query has to say. The rest of the server is the one in room.tsx. */
const { queries } = vi.hoisted(() => ({ queries: {} as Record<string, unknown> }));
vi.mock("convex/react", async () => ({
  ...(await import("./room")).convexReact,
  useQuery: (query: FunctionReference<"query">, args: unknown) => (args === "skip" ? undefined : queries[getFunctionName(query)]),
}));
vi.mock("../../src/lib/convex", () => ({ convex: { url: "https://test.invalid" } }));
vi.mock("../../src/lib/serverClock", () => ({ useServerNow: () => ({ now: () => Date.now(), ready: true }) }));
vi.mock("../../src/lib/image", async original => ({ ...await original(), shrinkImage: vi.fn<typeof shrinkImage>() }));

const NOW = Date.parse("2026-12-23T09:00:00Z");
const samples = [
  { id: "s1", name: "Test Hotel One", city: "Testville", lastSeenAt: Date.parse("2026-12-21T12:00:00Z") },
  { id: "s2", name: "Test Hotel Two", city: "Sampleton", lastSeenAt: Date.parse("2026-12-20T12:00:00Z") },
];
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148";

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  queries["samples:list"] = [];
  vi.mocked(shrinkImage).mockReset().mockImplementation(async file => file);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  resetServer();
  localStorage.clear();
  for (const name of Object.keys(queries)) delete queries[name];
});

const page = (path = "/solo") => {
  window.history.pushState({}, "", path);
  return render(<App />);
};
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const make = async () => {
  fireEvent.click(screen.getByRole("button", { name: "Make the room" }));
  await settle();
};
const heading = () => screen.getByRole("heading", { level: 1 }).textContent;
const words = () => document.body.textContent!;

describe("one person, two devices", () => {
  test("on a laptop it says so, and that the room's code is for the phone", () => {
    page();
    expect(heading()).toBe("You’re already two shoppers: this laptop and your phone.");
    expect(words()).toContain("QR code for your phone");
    expect(document.title).toBe("On your own - Same Second");
  });

  test("on a phone it's the other way round", () => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue(IPHONE);
    page();
    expect(heading()).toBe("You’re already two shoppers: this phone and your laptop.");
    expect(words()).toContain("4-digit code to type on your laptop");
    expect(words()).not.toContain("QR code");
  });

  test("nothing on the page promises that the prices will differ", () => {
    queries["samples:list"] = samples;
    page();
    expect(words()).not.toMatch(/cheaper|save|lower|more expensive|will (?:differ|be different)|targeted|tracked|personali[sz]ed/i);
  });

  test("their own hotel opens an ordinary room", async () => {
    const create = answers("rooms:create", { code: "0482" });
    page();
    type("Link to the hotel’s page", "https://www.booking.com/hotel/xx/test.html?aid=1");
    type("Hotel", "Test Hotel");
    type("Room", "Double room");
    type("Check-in", "2027-03-12");
    type("Check-out", "2027-03-14");
    type("Your nickname", "Ana");
    await make();
    expect(create).toHaveBeenCalledExactlyOnceWith({
      target: {
        kind: "hotel", app: "booking", appName: "Booking.com", url: "https://www.booking.com/hotel/xx/test.html",
        hotelName: "Test Hotel", option: "Double room", checkIn: "2027-03-12", checkOut: "2027-03-14", guests: 2,
      },
      nickname: "Ana", playerKey: getPlayerKey(), device: "laptop", tzOffsetMin: expect.any(Number),
    });
    expect(window.location.pathname).toBe("/r/0482");
  });

  test("a ride works too", async () => {
    const create = answers("rooms:create", { code: "0482" });
    page();
    fireEvent.click(screen.getByRole("radio", { name: "Ride" }));
    type("Pickup", "Test Road");
    type("Drop-off", "Test Airport");
    type("Ride type", "Comfort");
    type("Your nickname", "Ana");
    await make();
    expect(create.mock.calls[0]![0]).toMatchObject({ target: { kind: "ride", app: "uber", pickup: "Test Road" } });
  });
});

describe("hotels to try", () => {
  const chosen = () => screen.queryByRole("group", { name: "Hotels to try" })
    ?.querySelector<HTMLInputElement>("input:checked")!.closest("label")!.textContent;

  test.each([["none listed", []], ["the list still loading", undefined]])("with %s the page is whole without them", (_, list) => {
    queries["samples:list"] = list;
    page();
    screen.getByLabelText("Link to the hotel’s page");
    screen.getByRole("button", { name: "Choose a screenshot" });
    expect(screen.queryByRole("group", { name: "Hotels to try" })).toBeNull();
    expect(words()).not.toContain("public numbers");
  });

  test("each shows where it is and when a phone-only price was last seen there", () => {
    queries["samples:list"] = samples;
    page();
    const list = within(screen.getByRole("group", { name: "Hotels to try" }));
    expect(list.getAllByRole("radio").map(radio => radio.closest("label")!.textContent)).toEqual([
      "Test Hotel One, TestvillePhone-only price last seen 21 December",
      "Test Hotel Two, SampletonPhone-only price last seen 20 December",
      "Something of my own",
    ]);
    expect(words()).toContain("Rounds you open from this list don’t count in our public numbers.");
  });

  test("the first one is chosen already, so a nickname is all it takes", async () => {
    queries["samples:list"] = samples;
    const open = answers("samples:open", { code: "0482" });
    page();
    expect(chosen()).toMatch(/Test Hotel One/);
    expect(screen.queryByRole("textbox", { name: "Hotel" })).toBeNull();
    type("Your nickname", "Ana");
    await make();
    expect(open).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ sampleId: "s1", nickname: "Ana" }));
  });

  test("they come after the first draw, and the first is chosen if nothing was touched", () => {
    queries["samples:list"] = undefined;
    const { rerender } = page();
    expect(chosen()).toBeUndefined();
    act(() => screen.getByRole("heading", { level: 1 }).focus()); // the app does that itself, so that it's read out
    queries["samples:list"] = samples;
    rerender(<App />);
    expect(chosen()).toMatch(/Test Hotel One/);
  });

  test.each<[string, () => void]>([
    ["typed a link", () => type("Link to the hotel’s page", "https://www.booking.com/hotel/xx/test.html")],
    ["put the cursor somewhere", () => screen.getByLabelText("Hotel").focus()],
    ["chosen a ride", () => void fireEvent.click(screen.getByRole("radio", { name: "Ride" }))],
  ])("someone who has %s before they came keeps the page they had", (_, begin) => {
    queries["samples:list"] = undefined;
    const { rerender } = page();
    begin();
    const before = document.querySelector("form")!.innerHTML;
    const typed = (screen.getByLabelText("Link to the hotel’s page") as HTMLInputElement).value;
    queries["samples:list"] = samples;
    rerender(<App />);
    expect(document.querySelector("form")!.innerHTML).toBe(before);
    expect((screen.getByLabelText("Link to the hotel’s page") as HTMLInputElement).value).toBe(typed);
  });

  test("once someone has begun, a change of the list doesn't change what's chosen", () => {
    queries["samples:list"] = samples;
    const { rerender } = page();
    type("Your nickname", "Ana");
    queries["samples:list"] = samples.toReversed();
    rerender(<App />);
    expect(chosen()).toMatch(/Test Hotel One/);
  });

  test("picking another one sends only which one", async () => {
    queries["samples:list"] = samples;
    const create = answers("rooms:create", { code: "1111" });
    const open = answers("samples:open", { code: "0482" });
    page();
    fireEvent.click(screen.getByRole("radio", { name: /Test Hotel Two/ }));
    expect(screen.queryByRole("textbox", { name: "Hotel" })).toBeNull();
    type("Your nickname", "Ana");
    await make();
    expect(open).toHaveBeenCalledExactlyOnceWith(
      { sampleId: "s2", nickname: "Ana", playerKey: getPlayerKey(), device: "laptop", tzOffsetMin: expect.any(Number) });
    expect(create).not.toHaveBeenCalled();
    expect(window.location.pathname).toBe("/r/0482");
  });

  test("going back to their own keeps what they typed", () => {
    queries["samples:list"] = samples;
    page();
    fireEvent.click(screen.getByRole("radio", { name: "Something of my own" }));
    type("Hotel", "Test Hotel");
    fireEvent.click(screen.getByRole("radio", { name: /Test Hotel One/ }));
    fireEvent.click(screen.getByRole("radio", { name: "Something of my own" }));
    expect((screen.getByLabelText("Hotel") as HTMLInputElement).value).toBe("Test Hotel");
  });

  test("one that's taken off the list meanwhile can't be sent by mistake", () => {
    queries["samples:list"] = samples;
    const { rerender } = page();
    fireEvent.click(screen.getByRole("radio", { name: /Test Hotel Two/ }));
    queries["samples:list"] = samples.slice(0, 1);
    rerender(<App />);
    screen.getByRole("textbox", { name: "Hotel" });
    expect(chosen()).toBe("Something of my own");
  });

  test("a refusal shows by the button", async () => {
    queries["samples:list"] = samples;
    answers("samples:open", { problem: "That hotel is no longer on our list. Pick another." });
    page();
    fireEvent.click(screen.getByRole("radio", { name: /Test Hotel One/ }));
    await make();
    expect(screen.getByRole("alert").textContent).toBe("That hotel is no longer on our list. Pick another.");
    expect(window.location.pathname).toBe("/solo");
  });
});

describe("the same price on both", () => {
  const phone = price("Ana", 980000);
  const laptop = (amount: number, over = {}) => price("Ana 2", amount, { device: "laptop", ...over });
  type Set = { prices?: ReturnType<typeof price>[]; absent?: ReturnType<typeof gone>[]; target?: typeof hotel; alone?: boolean };

  async function reveal({ prices = [phone, laptop(980000)], absent = [], target = hotel, alone = true }: Set) {
    queries["samples:list"] = [];
    answers("rooms:create", { code: "0482" });
    if (alone) {
      page();
      await make(); // refused, because nothing is typed
      type("Link to the hotel’s page", "https://www.booking.com/hotel/xx/test.html");
      type("Hotel", "Test Hotel");
      type("Room", "Double room");
      type("Check-in", "2027-03-12");
      type("Check-out", "2027-03-14");
      type("Your nickname", "Ana");
      await make();
      cleanup();
    } else window.history.pushState({}, "", "/r/0482");
    const people = [...prices, ...absent];
    const view = {
      code: "0482", target, isSample: false, isHost: true, meId: "Ana", hostAwaySince: null, history: [], pattern: null,
      players: people.map(p => ({ playerId: p.playerId, nickname: p.nickname, device: "phone", isHost: p.playerId === "Ana", here: true })),
      round: {
        number: 1, state: "revealed", goAt: GO, captureEndsAt: GO + 90_000, revealAt: NOW + 1_000, playing: true, mine: null,
        statuses: people.map(p => ({ playerId: p.playerId, status: "locked" })), result: resultOf(prices, absent),
      },
    } as unknown as View;
    render(<Reveal view={view} seat={{ code: "4829", playerKey: "x".repeat(32) }} onAgain={async () => ({ goAt: 1 })} />);
    expect(words()).not.toContain("Same price"); // nothing is given away before the flip
    expect(screen.queryByRole("link")).toBeNull();
    await pass(1_050);
  }

  test("is said plainly, with another hotel to try", async () => {
    await reveal({});
    expect(heading()!.trim()).toBe("Same price on both this time.");
    expect(screen.getByRole("link", { name: "Try another hotel" }).getAttribute("href")).toBe("/solo");
    expect(words()).not.toMatch(/next time|will|might|usually/i);
  });

  test("on a ride it's another ride", async () => {
    await reveal({ target: ride as typeof hotel });
    expect(screen.getByRole("link", { name: "Try another ride" }).getAttribute("href")).toBe("/solo");
  });

  test.each<[string, Set, string]>([
    ["two people in an ordinary room", { alone: false }, "Everyone got the same price."],
    ["different prices", { prices: [phone, laptop(1120000)] }, "Book on your phone."],
    ["a third device that sent nothing", { absent: [gone("Bo", "missing")] }, "The 2 prices we compared are the same."],
  ])("%s get the usual words and no such button", async (_, set, sentence) => {
    await reveal(set);
    expect(heading()).toContain(sentence);
    expect(screen.queryByRole("link", { name: /^Try another/ })).toBeNull();
  });
});

describe("the reader on its own", () => {
  const RAW: RawReading = {
    isPriceScreen: true, appName: "Test Stays", offers: [{ option: "Double room", priceText: "US$1,234.56" }, { option: null, priceText: "$9" }],
    hotelName: "Test Hotel", checkIn: "Wed 13 Jan", checkOut: null, guests: "2 adults", from: null, to: null,
    taxes: "+ $12 taxes", clock: "9:41", labels: ["Mobile-only price", "1 left"],
  };
  const shot = new File(["x"], "shot.png", { type: "image/png" });
  const upload = vi.fn<typeof fetch>();
  beforeEach(() => {
    upload.mockReset().mockImplementation(async () => answered({ ok: true }));
    vi.stubGlobal("fetch", upload);
    answers("demo:begin", { demoId: "demo1" });
  });
  const choose = async (file: File = shot) => {
    fireEvent.change(document.querySelector("input[type=file]")!, { target: { files: [file] } });
    await settle();
  };
  const said = () => document.querySelector(".reader [aria-live]")!.textContent;
  const table = () => within(screen.getByRole("table")).getAllByRole("row").map(row => [...row.children].map(cell => cell.textContent));

  test("who reads it is said before anything is chosen", () => {
    page();
    const notice = screen.getByText(new RegExp(`${MODEL_COMPANY}’s AI`));
    const button = screen.getByRole("button", { name: "Choose a screenshot" });
    expect(notice.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(upload).not.toHaveBeenCalled();
  });

  test("a screenshot goes up with no room, and what was copied is shown as written", async () => {
    const begin = answers("demo:begin", { demoId: "demo1" });
    queries["demo:mine"] = { status: "reading", raw: null };
    const { rerender } = page();
    await choose();
    expect(shrinkImage).toHaveBeenCalledExactlyOnceWith(shot); // so nothing hidden in it is sent
    expect(begin).toHaveBeenCalledExactlyOnceWith({ playerKey: getPlayerKey() });
    expect(upload).toHaveBeenCalledOnce();
    expect(posted(upload.mock.calls[0]!)).toEqual({
      url: "https://test.invalid/api/mutation", path: "demo:send", args: { demoId: "demo1", playerKey: getPlayerKey() }, picture: "x",
    });
    expect(said()).toBe("Reading your screenshot.");

    queries["demo:mine"] = { status: "read", raw: RAW };
    rerender(<App />);
    expect(table()).toEqual([
      ["App", "Test Stays"], ["Double room", "US$1,234.56"], ["No name", "$9"], ["Hotel", "Test Hotel"],
      ["Check-in", "Wed 13 Jan"], ["Guests", "2 adults"], ["Taxes", "+ $12 taxes"], ["Clock", "9:41"],
      ["Notes", "Mobile-only price, 1 left"],
    ]);
    screen.getByRole("button", { name: "Try another screenshot" });
  });

  test("a screen that shows no price says so", async () => {
    queries["demo:mine"] = { status: "not_price", raw: null };
    page();
    await choose();
    expect(said()).toBe("That doesn’t look like a price screen.");
    expect(screen.queryByRole("table")).toBeNull();
  });

  test("with the AI down it says so, and points to a round", async () => {
    queries["demo:mine"] = { status: "down", raw: null };
    page();
    await choose();
    expect(said()).toContain("The AI isn’t available right now. In a round you can type the price instead.");
    expect(screen.getByRole("link", { name: "Start a round" }).getAttribute("href")).toBe("/new");
  });

  test("one slow or unusable reading is that picture's trouble, not the service's", async () => {
    queries["demo:mine"] = { status: "unread", raw: null };
    page();
    await choose();
    expect(said()).toBe("We couldn’t read that one. Try again.");
    expect(screen.queryByRole("link", { name: "Start a round" })).toBeNull();
    screen.getByRole("button", { name: "Try another screenshot" });
  });

  test.each([["being read", { status: "reading", raw: null }], ["not even known here", undefined]])(
    "a reading that is still %s after 2 minutes is treated as the AI being down", async (_, demo) => {
      queries["demo:mine"] = demo;
      const { rerender } = page();
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        await choose();
        act(() => void vi.advanceTimersByTime(119_000));
        expect(said()).toBe("Reading your screenshot.");
        act(() => void vi.advanceTimersByTime(2_000));
        expect(said()).toContain("The AI isn’t available right now. In a round you can type the price instead.");
        expect(document.querySelector(".reader button")!.getAttribute("aria-busy")).toBe("false");
        // If it does arrive after all, it's shown.
        queries["demo:mine"] = { status: "read", raw: RAW };
        rerender(<App />);
        expect(said()).not.toContain("The AI isn’t available");
        expect(table()[0]).toEqual(["App", "Test Stays"]);
        // Another one gets its own 2 minutes.
        queries["demo:mine"] = { status: "reading", raw: null };
        await choose();
        act(() => void vi.advanceTimersByTime(60_000));
        expect(said()).toBe("Reading your screenshot.");
      } finally {
        vi.useRealTimers();
      }
    });

  test("a result that has gone after its hour leaves the page as it was", async () => {
    queries["demo:mine"] = null;
    page();
    await choose();
    expect(said()).toBe("");
    screen.getByRole("button", { name: "Choose a screenshot" });
  });

  test.each<[string, () => void, string]>([
    ["the 6th in an hour", () => void answers("demo:begin", { problem: "Too many screenshots for now. Try again in a few minutes." }),
      "Too many screenshots for now. Try again in a few minutes."],
    ["a file that isn't a picture", () => void vi.mocked(shrinkImage).mockRejectedValue(new ImageProblem("That isn’t a picture. Send a screenshot.")),
      "That isn’t a picture. Send a screenshot."],
    ["an upload that fails", () => void upload.mockResolvedValue(new Response("", { status: 500 })), "That didn’t go through. Try again."],
    ["a refused picture", () => void upload.mockResolvedValue(answered({ problem: "That picture is too big." })), "That picture is too big."],
  ])("%s shows its sentence, and another can be chosen", async (_, breaks, sentence) => {
    breaks();
    queries["demo:mine"] = { status: "read", raw: RAW };
    page();
    await choose();
    expect(screen.getByRole("alert").textContent).toBe(sentence);
    expect(screen.queryByRole("table")).toBeNull();
    answers("demo:begin", { demoId: "demo2" });
    vi.mocked(shrinkImage).mockReset().mockImplementation(async file => file);
    upload.mockImplementation(async () => answered({ ok: true }));
    await choose();
    expect(screen.queryByRole("alert")).toBeNull();
    screen.getByRole("table");
  });

  test("while one is on its way the button doesn't open the picker again", async () => {
    upload.mockReturnValue(new Promise(() => {}));
    page();
    await choose();
    const opened = vi.spyOn(HTMLInputElement.prototype, "click");
    const button = screen.getByRole("button", { name: "Choose a screenshot" });
    expect(button.getAttribute("aria-busy")).toBe("true");
    await act(async () => fireEvent.click(button));
    expect(opened).not.toHaveBeenCalled();
    expect(said()).toBe("Reading your screenshot.");
  });
});
