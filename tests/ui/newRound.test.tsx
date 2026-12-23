import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { App } from "../../src/App";
import { getNickname, getPlayerKey, rememberNickname } from "../../src/lib/identity";
import { answers, clock, pass, resetServer, server, settle } from "./room";

vi.mock("convex/react", async () => (await import("./room")).convexReact);
vi.mock("../../src/lib/convex", () => ({ convex: { url: "https://test.invalid" } }));
vi.mock("../../src/lib/serverClock", async () => (await import("./room")).serverClock);

beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse("2026-12-23T09:00:00Z") });
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  resetServer();
  localStorage.clear();
});

function openAt(path: string) {
  window.history.pushState({}, "", path);
  render(<App />);
}
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const choose = (name: string) => fireEvent.click(screen.getByRole("radio", { name }));
const make = async () => {
  fireEvent.click(screen.getByRole("button", { name: "Make the room" }));
  await settle();
};
/** The page's heading, which has the focus so that it's read out. */
const expectHeading = (name: string) =>
  expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1, name }));
function fillRide() {
  type("Pickup", "Test Road");
  type("Drop-off", "Test Airport");
  type("Ride type", "Comfort");
  type("Your nickname", "Ana");
}

test("a ride goes to the server as typed, and the room opens", async () => {
  const create = answers("rooms:create", { code: "0482" });
  openAt("/new");
  screen.getByRole("heading", { level: 1, name: "What is everyone looking up?" });
  fillRide();
  await make();

  expect(create).toHaveBeenCalledExactlyOnceWith({
    target: { kind: "ride", app: "uber", appName: "Uber", pickup: "Test Road", dropoff: "Test Airport", option: "Comfort" },
    nickname: "Ana", playerKey: getPlayerKey(), device: "laptop", tzOffsetMin: expect.any(Number), isSample: false,
  });
  expect(window.location.pathname).toBe("/r/0482");
  expect(getNickname()).toBe("Ana");
});

test("a hotel is sent with its page, room, dates and guests", async () => {
  const create = answers("rooms:create", { code: "0482" });
  openAt("/new");
  choose("Hotel room");
  type("Link to the hotel’s page", "https://www.booking.com/hotel/xx/test.html?aid=1");
  type("Hotel", "Test Hotel");
  type("Room", "Double room");
  type("Check-in", "2027-03-12");
  type("Check-out", "2027-03-14");
  type("Guests", "3");
  type("Your nickname", "Ana");
  await make();

  expect(create.mock.calls[0]![0]).toMatchObject({
    target: {
      kind: "hotel", app: "booking", url: "https://www.booking.com/hotel/xx/test.html", hotelName: "Test Hotel",
      option: "Double room", checkIn: "2027-03-12", checkOut: "2027-03-14", guests: 3,
    },
  });
});

test("another app needs its name, and is said to be untested", async () => {
  const create = answers("rooms:create", { code: "0482" });
  openAt("/new");
  expect(screen.queryByText("Not tested yet.")).toBeNull();
  choose("Other");
  screen.getByText("Not tested yet.");
  fillRide();
  type("Name of the app", "Test Cabs");
  await make();
  expect(create.mock.calls[0]![0]).toMatchObject({ target: { app: "other", appName: "Test Cabs" } });
});

test("what's missing is said by the button, and nothing is sent", async () => {
  const create = answers("rooms:create", { code: "0482" });
  openAt("/new");
  await make();
  expect(screen.getByRole("alert").textContent).toBe("Type the pickup place, in 120 characters or fewer.");
  expect(create).not.toHaveBeenCalled();
  expect(window.location.pathname).toBe("/new");
});

test("a refusal and a failure each show, what was typed stays, and the button works again", async () => {
  const create = answers("rooms:create", { problem: "Too many rooms opened. Try again in a few minutes." });
  openAt("/new");
  fillRide();
  await make();
  expect(screen.getByRole("alert").textContent).toBe("Too many rooms opened. Try again in a few minutes.");

  create.mockRejectedValueOnce(new Error("offline"));
  await make();
  expect(screen.getByRole("alert").textContent).toBe("That didn’t go through. Try again.");

  create.mockResolvedValueOnce({ code: "0482" });
  await make();
  expect(create.mock.calls[2]![0]).toMatchObject({ target: { pickup: "Test Road" } });
  expect(window.location.pathname).toBe("/r/0482");
});

test.each([
  ["fast", 3, "2026-12-20", true], // the 23rd here is the 20th for everyone else
  ["slow", -3, "2026-12-23", false],
])("on a device whose clock is %s, a check-in date is judged by the server's today", async (_, days, checkIn, goes) => {
  clock.ahead = days * 86_400_000;
  const create = answers("rooms:create", { code: "0482" });
  openAt("/new");
  choose("Hotel room");
  type("Link to the hotel’s page", "https://www.booking.com/hotel/xx/test.html");
  type("Hotel", "Test Hotel");
  type("Room", "Double room");
  type("Check-in", checkIn);
  type("Check-out", "2026-12-28");
  type("Your nickname", "Ana");
  await make();
  expect(create).toHaveBeenCalledTimes(goes ? 1 : 0);
});

test("choosing the other kind and coming back keeps what was typed", () => {
  openAt("/new");
  fillRide();
  choose("Hotel room");
  expect(screen.getByLabelText("Pickup").closest("fieldset")!.hidden).toBe(true);
  choose("Ride");
  expect((screen.getByLabelText("Pickup") as HTMLInputElement).value).toBe("Test Road");
});

test("last time's nickname is filled in", () => {
  rememberNickname("Ben");
  openAt("/new");
  expect((screen.getByLabelText("Your nickname") as HTMLInputElement).value).toBe("Ben");
});

test("only ?sample=1 marks the room as one of our own tests", async () => {
  const create = answers("rooms:create", { code: "0482" });
  openAt("/new?sample=1");
  fillRide();
  await make();
  expect(create.mock.calls[0]![0]).toMatchObject({ isSample: true });
});

describe("the door of a room", () => {
  beforeEach(() => {
    server.view = null;
  });

  test("says what's looked up, and joins with a nickname", async () => {
    const peek = answers("rooms:peek", { found: true, kind: "hotel", appName: "Booking.com", open: true });
    const join = answers("rooms:join", { playerId: "player1" });
    openAt("/r/0482");
    await settle();
    expect(peek).toHaveBeenCalledExactlyOnceWith({ code: "0482", playerKey: getPlayerKey() });
    screen.getByRole("heading", { level: 1, name: "Everyone here is looking up a hotel room on Booking.com." });
    expect(document.title).toBe("Room 0482 - Same Second");

    type("Your nickname", "Ben");
    fireEvent.click(screen.getByRole("button", { name: "Join" }));
    await settle();
    expect(join).toHaveBeenCalledExactlyOnceWith(
      { code: "0482", playerKey: getPlayerKey(), nickname: "Ben", device: "laptop", tzOffsetMin: expect.any(Number) });
    expect(getNickname()).toBe("Ben");
  });

  test.each([
    "Someone here is already called Ana. Pick another name.", "This room is full", "Type a nickname.",
    "The host removed you from this room.", "This room has stopped taking new people.",
  ])("a refusal shows by the button: %s", async problem => {
    answers("rooms:peek", { found: true, kind: "ride", appName: "Uber", open: true });
    answers("rooms:join", { problem });
    openAt("/r/0482");
    await settle();
    fireEvent.click(screen.getByRole("button", { name: "Join" }));
    await settle();
    expect(screen.getByRole("alert").textContent).toBe(problem);
  });

  test("a code nobody has offers to try another", async () => {
    answers("rooms:peek", { found: false });
    openAt("/r/0482");
    await settle();
    expectHeading("No room has that code.");
    answers("rooms:peek", { found: true, kind: "ride", appName: "Uber", open: true });
    type("4-digit code", "0483");
    fireEvent.click(screen.getByRole("button", { name: "Join" }));
    await settle();
    expect(window.location.pathname).toBe("/r/0483");
    expectHeading("Everyone here is looking up a ride on Uber.");
  });

  test("typing the same code again looks again", async () => {
    const peek = answers("rooms:peek", { found: false });
    openAt("/r/0482");
    await settle();
    let found!: (answer: object) => void;
    peek.mockReturnValueOnce(new Promise(done => (found = done)));
    type("4-digit code", "0482");
    fireEvent.click(screen.getByRole("button", { name: "Join" }));
    await pass(500);
    screen.getByText("Connecting.");
    found({ found: false });
    await settle();
    expectHeading("No room has that code.");
    expect(peek).toHaveBeenCalledTimes(2);

    peek.mockResolvedValueOnce({ found: true, kind: "ride", appName: "Uber", open: true });
    type("4-digit code", "0482");
    fireEvent.click(screen.getByRole("button", { name: "Join" }));
    await settle();
    expectHeading("Everyone here is looking up a ride on Uber.");
  });

  test("someone the host removed is told at once, and can type another code", async () => {
    answers("rooms:peek", { found: true, kind: "ride", appName: "Uber", open: false, removed: true });
    openAt("/r/0482");
    await settle();
    expectHeading("The host removed you from this room.");
    screen.getByLabelText("4-digit code");
    expect(screen.queryByLabelText("Your nickname")).toBeNull();
  });

  test("a room that takes nobody new says so", async () => {
    answers("rooms:peek", { found: true, kind: "ride", appName: "Uber", open: false });
    openAt("/r/0482");
    await settle();
    expectHeading("This room isn’t taking new people.");
    screen.getByLabelText("4-digit code");
  });

  test("a refused or failed look can be tried again", async () => {
    const peek = answers("rooms:peek", { problem: "Too many tries. Wait a minute and try again." });
    openAt("/r/0482");
    await settle();
    expectHeading("Too many tries. Wait a minute and try again.");
    peek.mockRejectedValueOnce(new Error("offline"));
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await settle();
    expectHeading("That didn’t go through. Try again.");
    peek.mockResolvedValueOnce({ found: true, kind: "ride", appName: "Uber", open: true });
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await settle();
    screen.getByRole("button", { name: "Join" });
  });

  test("an address that can't be a code is never looked up", async () => {
    const peek = answers("rooms:peek", { found: false });
    openAt("/r/48291");
    await settle();
    expectHeading("No room has that code.");
    expect(peek).not.toHaveBeenCalled();
  });
});

describe("the connection", () => {
  test("nothing shows while a room opens quickly, then it says it's connecting", async () => {
    openAt("/r/0482");
    await pass(350);
    expect(screen.queryByText("Connecting.")).toBeNull();
    await pass(100);
    screen.getByText("Connecting.");
  });

  test("a dropped connection is said after 2 seconds, and goes when it's back", async () => {
    server.connected = false;
    window.history.pushState({}, "", "/new");
    const { rerender } = render(<App />);
    const line = "Your connection dropped. Trying again.";
    await pass(1_900);
    expect(screen.queryByText(line)).toBeNull();
    await pass(200);
    screen.getByText(line);
    server.connected = true;
    rerender(<App />);
    expect(screen.queryByText(line)).toBeNull();
  });
});
