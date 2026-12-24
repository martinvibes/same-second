import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { judge } from "../../convex/verdict";
import { buildEntry, type Edits } from "../../shared/match";
import { parsePrice } from "../../shared/money";
import type { Entry, Field, RawReading, Target } from "../../shared/types";
import { CheckYours, type Mine } from "../../src/room/CheckYours";
import { TypePrice } from "../../src/room/TypePrice";
import { GO, hotel, ride } from "../madeUp";

vi.mock("../../src/lib/serverClock", () => ({ useServerNow: () => ({ now: () => Date.now(), ready: true }) }));

const NOW = Date.UTC(2026, 11, 28, 7, 15);
beforeEach(() => void vi.useFakeTimers({ now: NOW }));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

type Offers = RawReading["offers"];
const offers = (...list: [string | null, string | null][]): Offers => list.map(([option, priceText]) => ({ option, priceText }));
const rideScreen = (over: Partial<RawReading> = {}): RawReading => ({
  isPriceScreen: true, appName: "Uber", offers: offers(["Uber X", "₦9,800"]), hotelName: null, checkIn: null,
  checkOut: null, guests: null, from: "Lekki Phase 1", to: "Airport", taxes: null, clock: "8:14", labels: [], ...over,
});
const hotelScreen = (over: Partial<RawReading> = {}): RawReading => rideScreen({
  appName: "Booking.com", offers: offers(["Double Room", "₦90,000"]), from: null, to: null,
  hotelName: "Sea View", checkIn: "Mon, 28 Dec", checkOut: "30 Dec 2026", guests: "2 adults", ...over,
});

// The server's own rules, so a price locked in here would be locked in there.
const who = { playerId: "p1", nickname: "Ada", device: "phone" as const, tzOffsetMin: 60 };
const server = (target: Target, raw: RawReading | null) =>
  vi.fn<(edits: Edits) => Promise<Entry | { problem: string }>>(async edits => buildEntry(target, raw, edits, who));

type Set = { onConfirm?: (edits: Edits) => Promise<unknown>; again?: (() => void) | null; shot?: string | null; left?: number; sending?: boolean };

function check(target: Target, raw: RawReading | null, { onConfirm, again = null, shot = "blob:shot", left = 90, sending = false }: Set = {}) {
  const send = server(target, raw);
  const mine = { entryId: "e1", attempt: 1, status: "check", why: null, confirmBy: NOW + left * 1000, raw, entry: null };
  const { container } = render(<CheckYours target={target} mine={mine as unknown as Mine} shot={shot}
    onConfirm={onConfirm ?? send} onSendAnother={again} sending={sending} />);
  return { send, container };
}
const typeIt = (target: Target) => {
  const send = server(target, null);
  render(<TypePrice target={target} onSend={send} />);
  return send;
};

const press = async (name: string) => {
  await act(async () => fireEvent.click(screen.getByRole("button", { name })));
};
const lockIn = () => press("Lock it in");
const choose = (name: string | RegExp) => fireEvent.click(screen.getByRole("radio", { name }));
const answer = (question: string, reply: "Yes" | "No") =>
  fireEvent.click(within(screen.getByRole("group", { name: question })).getByRole("radio", { name: reply }));
const priceBox = () => screen.getByRole<HTMLInputElement>("textbox", { name: /^Price/ });
const write = (text: string) => fireEvent.change(priceBox(), { target: { value: text } });
const currencies = () => screen.queryByRole<HTMLSelectElement>("combobox", { name: "Currency" });
const inCurrency = (code: string) => fireEvent.change(currencies()!, { target: { value: code } });
const questions = () => [...document.querySelectorAll(".questions [aria-labelledby]")]
  .map(group => document.getElementById(group.getAttribute("aria-labelledby")!)!.textContent);
const refusal = () => screen.queryByRole("alert")?.textContent ?? null;
/** Whether the refusal is at this box: the cursor is in it, and the sentence describes it or the group it's in. */
const at = (box: HTMLElement) => document.activeElement === box
  && !!box.closest(`[aria-describedby~="${screen.getByRole("alert").id}"]`);

/** What they're told before they lock it in, if the comparison will leave it out. */
const notice = () => document.querySelector("[aria-live].notice")!.textContent || null;
const leftOutAlone = (entry: Entry) => judge([entry], [], GO).excluded.length > 0; // whatever the others send

/** What the server made of the last press. */
async function locked(send: ReturnType<typeof server>): Promise<Entry> {
  const entry = await send.mock.results.at(-1)!.value;
  if ("problem" in entry) throw new Error(entry.problem);
  return entry;
}

test("with nothing to ask, it's the price, the button and the picture", async () => {
  const { send, container } = check(ride, rideScreen());
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Is this your price?");
  expect(container.querySelector(".read-price")!.textContent).toBe("₦9,800");
  expect(questions()).toEqual([]);
  expect(screen.getByRole("img", { name: "Your screenshot" }).getAttribute("src")).toBe("blob:shot");
  await lockIn();
  expect(send).toHaveBeenCalledExactlyOnceWith({ answers: {} });
  expect(await locked(send)).toMatchObject({ amountMinor: 980000, currency: "NGN", typed: false });
});

test("without the picture there is no broken image", () => {
  check(ride, rideScreen(), { shot: null });
  expect(screen.queryByRole("img")).toBeNull();
  expect(screen.getByRole("button", { name: "Lock it in" })).toBeDefined();
});

// Every case in tests/unit/match.test.ts where the screen doesn't settle something.
describe("each open question", () => {
  const trip = "Is it the same trip?";
  const sameHotel = "Is it the same hotel?";
  const dates = "Are the dates the same?";
  const guests = "Is it for 2 guests?";
  const room = "Is it the same room?";
  // The case, the round, the screen, the question it opens, and the texts shown with it.
  const cases: [string, Target, RawReading, Field, string, string[]][] = [
    ["no app shown", ride, rideScreen({ appName: null, offers: offers(["X", "₦9,800"]) }), "app", "Is this Uber?",
      ["Your screen doesn’t show it."]],
    ["a trip worded differently", ride, rideScreen({ to: "Murtala Muhammed Airport" }), "place", trip,
      ["Lekki Phase 1 to Airport", "Lekki Phase 1 to Murtala Muhammed Airport"]],
    ["one end not shown", ride, rideScreen({ to: null }), "place", trip, ["Lekki Phase 1 to (not shown)"]],
    ["no trip shown", ride, rideScreen({ from: null, to: " " }), "place", trip, ["Your screen doesn’t show it."]],
    ["another hotel name", hotel, hotelScreen({ hotelName: "Sea View Lodge" }), "place", sameHotel, ["Sea View", "Sea View Lodge"]],
    ["no hotel name", hotel, hotelScreen({ hotelName: null }), "place", sameHotel, ["Sea View"]],
    ["unreadable dates", hotel, hotelScreen({ checkIn: "03/04" }), "dates", dates,
      ["28 Dec 2026 to 30 Dec 2026", "03/04 to 30 Dec 2026"]],
    ["one date not shown", hotel, hotelScreen({ checkOut: null }), "dates", dates, ["Mon, 28 Dec to (not shown)"]],
    ["no dates", hotel, hotelScreen({ checkIn: null, checkOut: null }), "dates", dates, ["28 Dec 2026 to 30 Dec 2026"]],
    ["unreadable guests", hotel, hotelScreen({ guests: "Family" }), "guests", guests, ["Family"]],
    ["no guests", hotel, hotelScreen({ guests: null }), "guests", guests, ["Your screen doesn’t show it."]],
    ["a ride with no name", ride, rideScreen({ offers: offers([null, "₦9,800"]) }), "option", "Is this UberX?",
      ["Your screen doesn’t show it."]],
    ["a room worded differently", hotel, hotelScreen({ offers: offers(["Standard Double", "₦90,000"]) }), "option", room,
      ["Double Room", "Standard Double"]],
    ["a room with no name", hotel, hotelScreen({ offers: offers(["", "₦90,000"]) }), "option", room, ["Double Room"]],
    ["a dollar sign", ride, rideScreen({ offers: offers(["UberX", "$24.90"]) }), "currency", "Is it in US dollars?", []],
    ["a yen sign", ride, rideScreen({ offers: offers(["UberX", "¥900"]) }), "currency", "Is it in Japanese yen?", []],
  ];

  describe.each(cases)("%s", (_, target, raw, field, question, texts) => {
    test.each(["Yes", "No"] as const)("%s is taken, with the price that was on screen", async reply => {
      const { send, container } = check(target, raw);
      expect(questions()).toEqual([question]);
      for (const text of texts) expect(screen.getByRole("group").closest("li")!.textContent).toContain(text);

      await lockIn(); // nothing is answered for them
      expect(refusal()).toBe("Please answer every question first.");

      answer(question, reply);
      const shown = container.querySelector(".read-price")!.textContent!;
      if (field === "currency" && reply === "No") inCurrency(shown.startsWith("$") ? "CAD" : "CNY");
      const told = notice();
      await lockIn();
      expect(refusal()).toBeNull();
      const entry = await locked(send);
      expect(told).toBe(leftOutAlone(entry) ? "This won’t be compared, because it isn’t what the round asked for." : null);
      expect(entry).toMatchObject({ amountMinor: parsePrice(shown, entry.currency)!.amountMinor, typed: false });
      const agreed = field === "currency"
        ? entry.currency === parsePrice(shown)!.currency : entry.seen[field] !== "mismatch";
      expect(agreed).toBe(reply === "Yes");
    });
  });

  test("two at once are both asked", async () => {
    const { send } = check(ride, rideScreen({ to: null, offers: offers(["UberX", "$24.90"]) }));
    expect(questions()).toEqual([trip, "Is it in US dollars?"]);
    answer(trip, "Yes");
    await lockIn();
    expect(refusal()).toBe("Please answer every question first.");
    expect(at(within(screen.getByRole("group", { name: "Is it in US dollars?" })).getByRole("radio", { name: "Yes" }))).toBe(true);
    answer("Is it in US dollars?", "Yes");
    expect(refusal()).toBeNull(); // it's answered
    await lockIn();
    expect(await locked(send)).toMatchObject({ currency: "USD", seen: { place: "word", currency: "seen" } });
  });
});

describe("a price the comparison will leave out", () => {
  test.each<[string, Target, RawReading, string]>([
    ["another app", ride, rideScreen({ appName: "Bolt", offers: offers(["X", "₦9,800"]) }),
      "This won’t be compared: Bolt, but the round is for Uber."],
    ["other dates", hotel, hotelScreen({ checkIn: "27 Dec" }),
      "This won’t be compared: 27 Dec to 30 Dec 2026, but the round is for 28 Dec 2026 to 30 Dec 2026."],
    ["more guests", hotel, hotelScreen({ guests: "3 adults" }), "This won’t be compared: 3 guests, but the round is for 2 guests."],
    ["a range", ride, rideScreen({ offers: offers(["UberX", "₦9,800 - ₦11,000"]) }),
      "This won’t be compared, because it’s a price range."],
  ])("%s: they're told before they lock it in", async (_, target, raw, sentence) => {
    const { send } = check(target, raw);
    expect(notice()).toBe(sentence);
    await lockIn();
    expect(leftOutAlone(await locked(send))).toBe(true);
  });

  test("another ride type, as soon as they pick it", () => {
    check(ride, rideScreen({ offers: offers(["Comfort", "₦12,000"], [null, "₦9,800"]) }));
    choose(/Comfort/);
    expect(notice()).toBe("This won’t be compared: Comfort, but the round is for UberX.");
    choose(/No name/);
    expect(notice()).toBeNull();
  });

  test("a no that is changed to a yes takes it back", () => {
    check(ride, rideScreen({ to: null }));
    expect(notice()).toBeNull();
    answer("Is it the same trip?", "No");
    expect(notice()).not.toBeNull();
    answer("Is it the same trip?", "Yes");
    expect(notice()).toBeNull();
  });

  test("a range they type, and one they correct", async () => {
    const send = typeIt(ride);
    write("₦9,800 - ₦11,000");
    choose("UberX, as the room asked");
    expect(notice()).toBe("This won’t be compared, because it’s a price range.");
    await lockIn();
    expect(leftOutAlone(await locked(send))).toBe(true);
    write("₦9,800");
    expect(notice()).toBeNull();
  });

  const unreadScreen = (target: Target) => check(target, null).send;
  describe.each([["typing a price", typeIt], ["a screenshot nobody could read", unreadScreen]])("%s", (_, open) => {
    const hint = () => screen.queryByText(/^We can only compare prices for the same/);
    const other = (label: string, text: string) =>
      fireEvent.change(screen.getByRole("textbox", { name: `${label}, as you see it` }), { target: { value: text } });

    test.each<[Target, string, string, string, string]>([
      [ride, "Ride type", "₦12,000", "Comfort", "Comfort, but the round is for UberX."],
      [hotel, "Room", "₦80,000", " Twin Room ", "Twin Room, but the round is for Double Room."],
    ])("something else than the round asked for ($kind)", async (target, label, amount, text, reason) => {
      const send = open(target);
      write(amount);
      choose("Something else");
      expect(notice()).toBeNull(); // nothing is written yet, so there's only the rule
      expect(hint()).not.toBeNull();
      other(label, text);
      expect(notice()).toBe(`This won’t be compared: ${reason}`);
      expect(hint()).toBeNull();
      await lockIn();
      expect(leftOutAlone(await locked(send))).toBe(true);
    });

    test.each(["Uber X", "uberx", "X"])("%s is the same thing, so there's no notice", async text => {
      const send = open(ride);
      write("₦9,800");
      choose("Something else");
      other("Ride type", text);
      expect(notice()).toBeNull();
      await lockIn();
      expect(leftOutAlone(await locked(send))).toBe(false);
    });

    test("choosing what the room asked for takes the notice back", () => {
      open(ride);
      choose("Something else");
      other("Ride type", "Comfort");
      expect(notice()).not.toBeNull();
      choose("UberX, as the room asked");
      expect(notice()).toBeNull();
    });
  });

  // Nobody can know the others' currency before every price is locked in, so this is only said as a rule.
  test("wherever a currency is chosen, it says which prices can be compared", () => {
    const rule = "We can only compare prices in the same currency.";
    check(ride, rideScreen({ offers: offers(["UberX", "$24.90"]) }));
    expect(screen.queryByText(rule)).toBeNull();
    answer("Is it in US dollars?", "No");
    expect(document.getElementById(currencies()!.getAttribute("aria-describedby")!)!.textContent).toBe(rule);
  });
});

describe("a price that could be in several currencies", () => {
  const dollars = rideScreen({ offers: offers(["UberX", "$24.90"]) });

  test("saying no isn't enough, they have to choose one", async () => {
    const { send } = check(ride, dollars);
    expect(currencies()).toBeNull();
    answer("Is it in US dollars?", "No");
    expect(currencies()!.value).toBe("");
    await lockIn();
    expect(refusal()).toBe("Which currency is this price in?");
    inCurrency("CAD");
    await lockIn();
    expect(await locked(send)).toMatchObject({ currency: "CAD", amountMinor: 2490, seen: { currency: "word" } });
  });

  test("a bare number asks for the currency straight away", async () => {
    const { send } = check(ride, rideScreen({ offers: offers(["UberX", "1200"]) }));
    expect(questions()).toEqual([]);
    await lockIn();
    expect(refusal()).toBe("Which currency is this price in?");
    inCurrency("JPY");
    await lockIn();
    expect(await locked(send)).toMatchObject({ currency: "JPY", amountMinor: 1200, typed: false });
  });

  test("a dollar price typed over a naira one asks for the currency", async () => {
    const { send } = check(ride, rideScreen());
    await press("Change the price");
    write("$30");
    await lockIn();
    expect(refusal()).toBe("Which currency is this price in?");
    inCurrency("USD");
    await lockIn();
    expect(await locked(send)).toMatchObject({ currency: "USD", amountMinor: 3000, typed: true });
  });

  test("another sign than the one asked about brings the list, and a clear one brings nothing", async () => {
    const { send } = check(ride, dollars);
    answer("Is it in US dollars?", "Yes");
    await press("Change the price");
    write("¥900");
    expect(questions()).toEqual([]);
    expect(currencies()).not.toBeNull();
    inCurrency("CNY");
    write("₦9,900");
    expect(currencies()).toBeNull();
    await lockIn();
    expect(await locked(send)).toMatchObject({ currency: "NGN", amountMinor: 990000 });
  });
});

describe("changing the price", () => {
  test("turns it into a box, says what that means, and marks it as typed", async () => {
    const { send, container } = check(ride, rideScreen());
    expect(screen.queryByRole("textbox")).toBeNull();
    await press("Change the price");
    expect(container.querySelector(".read-price")).toBeNull();
    expect(priceBox().value).toBe("₦9,800");
    expect(document.activeElement).toBe(priceBox());
    expect(document.getElementById(priceBox().getAttribute("aria-describedby")!)!.textContent).toMatch(/“typed by hand”/);
    write("₦9,900");
    await lockIn();
    expect(await locked(send)).toMatchObject({ amountMinor: 990000, typed: true });
  });

  test.each([["₦9,8OO"], [null]])("a price read as %s opens the box by itself", async priceText => {
    const { send } = check(ride, rideScreen({ offers: offers(["UberX", priceText]) }));
    expect(priceBox().value).toBe(priceText ?? "");
    await lockIn();
    expect(refusal()).toBe("That doesn’t look like a price.");
    write("₦9,800");
    await lockIn();
    expect(await locked(send)).toMatchObject({ amountMinor: 980000, typed: true });
  });
});

describe("several prices on the screen", () => {
  const rides = rideScreen({ offers: offers(["Comfort", "₦12,000"], ["Black", "$20"], [null, "₦21,500"]) });

  test("they choose theirs, and only then can it be locked in", async () => {
    const { send } = check(ride, rides);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Which price is yours?");
    expect(screen.getAllByRole("radio").map(radio => radio.closest("label")!.textContent))
      .toEqual(["Comfort₦12,000", "Black$20", "No name₦21,500"]);
    expect(screen.queryAllByRole("radio", { checked: true })).toEqual([]);
    expect(screen.queryByRole("button", { name: "Lock it in" })).toBeNull();
    choose(/Comfort/);
    await lockIn();
    expect(await locked(send)).toMatchObject({ amountMinor: 1200000, seen: { option: "mismatch" } });
  });

  test("the questions follow the choice, and start again with another one", async () => {
    const { send } = check(ride, rides);
    choose(/Black/);
    expect(questions()).toContain("Is it in US dollars?");
    answer("Is it in US dollars?", "Yes");
    choose(/No name/);
    expect(questions()).toContain("Is this UberX?");
    expect(questions()).not.toContain("Is it in US dollars?");
    choose(/Black/);
    await lockIn();
    expect(refusal()).toBe("Please answer every question first.");
    choose(/No name/);
    answer("Is this UberX?", "Yes");
    await lockIn();
    expect(await locked(send)).toMatchObject({ amountMinor: 2150000, seen: { option: "word" } });
  });

  test("they're told what the room asked for, even when there's only one other price", () => {
    check(ride, rideScreen({ offers: offers(["Comfort", "₦12,000"]) }));
    expect(screen.getByText("The room asked for UberX.")).toBeDefined();
    expect(screen.getAllByRole("radio")).toHaveLength(1);
    cleanup();
    check(hotel, hotelScreen({ offers: offers(["Twin", "₦80,000"], ["Queen", "₦90,000"]) }));
    expect(screen.getByText("The round asked for Double Room.")).toBeDefined();
  });

  test("the one the room asked for is found without asking", async () => {
    const { send } = check(ride, rideScreen({ offers: offers(["Comfort", "₦12,000"], ["Uber X", "₦9,800"]) }));
    expect(screen.queryAllByRole("radio")).toEqual([]);
    await lockIn();
    expect(await locked(send)).toMatchObject({ amountMinor: 980000, seen: { option: "seen" } });
  });
});

describe("a screenshot nobody could read", () => {
  test.each([
    ["no reading", null], ["not a price screen", rideScreen({ isPriceScreen: false })],
    ["no prices", rideScreen({ offers: [] })],
  ])("%s: they type it, and it still counts", async (_, raw) => {
    const { send } = check(ride, raw);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("We couldn’t read that one.");
    expect(screen.getByText("Type the price and it still counts.")).toBeDefined();
    write("₦9,800");
    choose("UberX, as the room asked");
    await lockIn();
    expect(await locked(send)).toMatchObject({ amountMinor: 980000, currency: "NGN", typed: true, seen: { option: "word" } });
  });
});

describe("the cursor", () => {
  test("stays on the question someone answers, though another is still open", async () => {
    check(ride, rideScreen({ to: null, offers: offers(["UberX", "$24.90"]) }));
    await lockIn();
    const yes = within(screen.getByRole("group", { name: "Is it the same trip?" })).getByRole("radio", { name: "Yes" });
    expect(at(yes)).toBe(true);
    fireEvent.click(yes);
    expect(document.activeElement).toBe(yes);
    expect(refusal()).toBeNull();
  });

  test("stays in the price while it's corrected, though the list of currencies goes and comes back", async () => {
    typeIt(ride);
    write("9800");
    await lockIn();
    expect(at(currencies()!)).toBe(true);
    priceBox().focus();
    for (const text of ["₦9800", "9800"]) write(text);
    expect(refusal()).toBe("Which currency is this price in?");
    expect(document.activeElement).toBe(priceBox());
  });
});

describe("typing a price", () => {
  test("nothing is chosen for them, and each refusal says what's missing", async () => {
    const send = typeIt(ride);
    expect(priceBox().value).toBe("");
    expect(currencies()).toBeNull();
    expect(screen.queryAllByRole("radio", { checked: true })).toEqual([]);
    await lockIn();
    expect(refusal()).toBe("That doesn’t look like a price.");
    expect(at(priceBox())).toBe(true);
    write("$24.90");
    await lockIn();
    expect(refusal()).toBe("Which currency is this price in?");
    expect(at(currencies()!)).toBe(true);
    inCurrency("USD");
    await lockIn();
    expect(refusal()).toBe("Pick the ride type.");
    expect(at(screen.getByRole("radio", { name: "UberX, as the room asked" }))).toBe(true);
    choose("UberX, as the room asked");
    await lockIn();
    expect(refusal()).toBeNull();
    expect(send).toHaveBeenLastCalledWith({ priceText: "$24.90", currency: "USD", option: "UberX" });
    expect(await locked(send)).toMatchObject({ amountMinor: 2490, currency: "USD", typed: true });
  });

  test("the currency is asked only when the price leaves it open", () => {
    typeIt(ride);
    const asks = ["9800", "₦9,800", "$9", "US$9", "nine"].filter(text => {
      write(text);
      return currencies() !== null;
    });
    expect(asks).toEqual(["9800", "$9"]);
  });

  test("a currency chosen for one text isn't sent with a clear one", async () => {
    const send = typeIt(ride);
    write("9800");
    inCurrency("USD");
    write("₦9,800");
    choose("UberX, as the room asked");
    await lockIn();
    expect(send).toHaveBeenLastCalledWith({ priceText: "₦9,800", option: "UberX" });
  });

  test("common currencies come first, then the rest by name", () => {
    typeIt(ride);
    write("9800");
    const codes = [...currencies()!.options].map(option => option.value);
    expect(codes.slice(0, 10)).toEqual(["", "NGN", "USD", "GBP", "EUR", "GHS", "KES", "ZAR", "CAD", "INR"]);
    expect(new Set(codes).size).toBe(codes.length);
    expect(codes).toEqual(expect.arrayContaining(["JPY", "XOF", "BRL", "AED"]));
    const rest = [...currencies()!.options].slice(10).map(option => option.textContent!);
    expect(rest).toEqual(rest.toSorted((a, b) => a.localeCompare(b, "en")));
  });

  test("something else opens a box, and what they write is what's sent", async () => {
    const send = typeIt(ride);
    write("₦12,000");
    expect(screen.queryByRole("textbox", { name: "Ride type, as you see it" })).toBeNull();
    choose("Something else");
    await lockIn();
    expect(refusal()).toBe("Pick the ride type.");
    expect(at(screen.getByRole("textbox", { name: "Ride type, as you see it" }))).toBe(true);
    fireEvent.change(screen.getByRole("textbox", { name: "Ride type, as you see it" }), { target: { value: "Comfort" } });
    await lockIn();
    expect(send).toHaveBeenLastCalledWith({ priceText: "₦12,000", option: "Comfort" });
    expect((await locked(send)).seen.option).toBe("mismatch");
  });

  test("a hotel asks for the room", async () => {
    const send = typeIt(hotel);
    write("₦90,000");
    choose("Double Room, as the round asked");
    await lockIn();
    expect((await locked(send)).seen).toEqual(
      { app: "word", place: "word", dates: "word", guests: "word", option: "word", currency: "word" });
    choose("Something else");
    expect(screen.getByRole("textbox", { name: "Room, as you see it" })).toBeDefined();
  });

  test("the app's name is said unless the ride type already has it", () => {
    typeIt({ ...ride, option: "Comfort" });
    expect(screen.getByRole("radio", { name: "Uber Comfort, as the room asked" })).toBeDefined();
  });

  test("Back is there only when there's somewhere to go", () => {
    const back = vi.fn<() => void>();
    const { rerender } = render(<TypePrice target={ride} onSend={server(ride, null)} onBack={back} />);
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(back).toHaveBeenCalledOnce();
    rerender(<TypePrice target={ride} onSend={server(ride, null)} />);
    expect(screen.queryByRole("button", { name: "Back" })).toBeNull();
  });
});

describe("when it isn't taken", () => {
  const usable = () => !screen.getByRole<HTMLButtonElement>("button", { name: "Lock it in" }).disabled;

  test.each([
    ["a refusal", async () => ({ problem: "That's too late." }), "That’s too late."],
    ["a dropped network", async () => { throw new Error("offline"); }, "That didn’t go through. Try again."],
  ])("%s shows its sentence and the button works again", async (_, fails, sentence) => {
    const onConfirm = vi.fn<(edits: Edits) => Promise<unknown>>().mockImplementationOnce(fails).mockResolvedValue({ ok: true });
    check(ride, rideScreen(), { onConfirm });
    await lockIn();
    expect(refusal()).toBe(sentence);
    expect(usable()).toBe(true);
    await lockIn();
    expect(onConfirm).toHaveBeenCalledTimes(2);
    expect(refusal()).toBeNull();
  });

  test("a second press while it's sending does nothing", async () => {
    const onConfirm = vi.fn<(edits: Edits) => Promise<unknown>>(() => new Promise(() => {}));
    check(ride, rideScreen(), { onConfirm });
    await lockIn();
    expect(usable()).toBe(false);
    await lockIn();
    expect(onConfirm).toHaveBeenCalledOnce();
  });
});

describe("around it", () => {
  test("another screenshot can be sent only while there's time", async () => {
    const again = vi.fn<() => void>();
    check(ride, rideScreen(), { again });
    await press("Send another screenshot");
    expect(again).toHaveBeenCalledOnce();
    cleanup();
    check(ride, rideScreen(), { again: null });
    expect(screen.queryByRole("button", { name: "Send another screenshot" })).toBeNull();
  });

  describe("while another screenshot is being sent", () => {
    const two = offers(["Comfort", "₦12,000"], ["Black", "₦20,000"]);
    test.each([
      ["under one price", rideScreen()],
      ["under a list of prices", rideScreen({ offers: two })],
      ["under the box to type in", null],
    ])("the button %s says so, keeps the focus and can't be pressed", async (_, raw) => {
      const again = vi.fn<() => void>();
      const props = { target: ride, shot: null, onConfirm: async () => null, onSendAnother: again };
      const mine = { entryId: "e1", attempt: 1, status: "check", confirmBy: null, raw } as unknown as Mine;
      const { rerender } = render(<CheckYours {...props} mine={mine} sending={false} />);
      const button = screen.getByRole("button", { name: "Send another screenshot" });
      expect(button.getAttribute("aria-busy")).toBe("false");
      button.focus();

      rerender(<CheckYours {...props} mine={mine} sending />);
      expect(screen.getByRole("button", { name: "Sending your new screenshot…" })).toBe(button);
      expect(button.getAttribute("aria-busy")).toBe("true");
      expect(document.activeElement).toBe(button);
      await press("Sending your new screenshot…");
      expect(again).not.toHaveBeenCalled();

      rerender(<CheckYours {...props} mine={mine} sending={false} />);
      await press("Send another screenshot");
      expect(again).toHaveBeenCalledOnce();
    });

    test("the price can still be locked in", async () => {
      const { send } = check(ride, rideScreen(), { again: () => {}, sending: true });
      await lockIn();
      expect(send).toHaveBeenCalledOnce();
    });

    test("it says so until the answer comes, even past the end, and then the heading takes the focus", () => {
      const props = { target: ride, shot: null, onConfirm: async () => null, onSendAnother: null };
      const mine = { entryId: "e1", attempt: 1, status: "check", confirmBy: null, raw: rideScreen() } as unknown as Mine;
      const { rerender } = render(<CheckYours {...props} mine={mine} sending />);
      screen.getByRole("button", { name: "Sending your new screenshot…" }).focus();
      rerender(<CheckYours {...props} mine={mine} sending={false} />);
      expect(screen.queryByRole("button", { name: /screenshot/ })).toBeNull();
      expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 }));
    });
  });

  test("when the time ends with the focus on that button, the heading gets it", () => {
    const props = { target: ride, shot: null, onConfirm: async () => null, sending: false };
    const mine = { entryId: "e1", attempt: 1, status: "check", confirmBy: null, raw: rideScreen() } as unknown as Mine;
    const { rerender } = render(<CheckYours {...props} mine={mine} onSendAnother={() => {}} />);
    screen.getByRole("button", { name: "Send another screenshot" }).focus();
    rerender(<CheckYours {...props} mine={mine} onSendAnother={null} />);
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 }));
  });

  test("the seconds left show only for the last 20", async () => {
    const { container } = check(ride, rideScreen(), { left: 22 });
    const time = () => container.querySelector(".time-left [aria-hidden]")?.textContent ?? null;
    await act(() => vi.advanceTimersByTimeAsync(1_000));
    expect(time()).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(1_050));
    expect(time()).toBe("20 seconds left");
    await act(() => vi.advanceTimersByTimeAsync(19_000));
    expect(time()).toBe("1 second left");
    await act(() => vi.advanceTimersByTimeAsync(1_000));
    expect(time()).toBeNull();
  });

  test("someone still choosing between prices sees them too", () => {
    const { container } = check(ride, rideScreen({ offers: offers(["Comfort", "₦12,000"], ["Black", "₦20,000"]) }), { left: 9 });
    expect(container.querySelector(".time-left [aria-hidden]")?.textContent).toBe("9 seconds left");
  });

  test("a new reading starts clean", async () => {
    const props = { target: ride, shot: null, onConfirm: async () => null, onSendAnother: null, sending: false };
    const reading = (attempt: number, priceText: string) =>
      ({ entryId: "e1", attempt, status: "check", confirmBy: null, raw: rideScreen({ offers: offers(["UberX", priceText]) }) }) as unknown as Mine;
    const { rerender } = render(<CheckYours {...props} mine={reading(1, "₦9,800")} />);
    await press("Change the price");
    write("₦1");
    rerender(<CheckYours {...props} mine={reading(2, "₦9,700")} />);
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.getByText("₦9,700")).toBeDefined();
  });
});
