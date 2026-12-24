import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { App } from "../../src/App";
import { Crash } from "../../src/components/Crash";
import { getPlayerKey } from "../../src/lib/identity";
import type { View } from "../../src/room/Reveal";
import { answers, clock, END, GO, HOTEL, pass, playing, resetServer, room, server, settle } from "./room";

vi.mock("convex/react", async () => (await import("./room")).convexReact);
vi.mock("../../src/lib/convex", () => ({ convex: { url: "https://test.invalid" } }));
vi.mock("../../src/lib/serverClock", async () => (await import("./room")).serverClock);
vi.mock("../../src/room/CheckYours", async () => (await import("./room")).standIn("CheckYours"));
vi.mock("../../src/room/Reveal", async () => (await import("./room")).standIn("Reveal"));

const PHONE = "Mozilla/5.0 (Linux; Android 15) Mobile";
const RETRY = "That didn’t go through. Try again.";

beforeEach(() => {
  vi.useFakeTimers({ now: GO - 60_000 });
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null); // jsdom can't draw
  navigator.sendBeacon = vi.fn<Navigator["sendBeacon"]>(() => true);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
  resetServer();
  localStorage.clear();
});

let rerender: (ui: React.ReactElement) => void;
/** Opens the room's page as it would be at `at`, a moment on the server's clock. */
async function open(view: View | Error, at = GO - 60_000) {
  server.view = view;
  vi.setSystemTime(at + clock.ahead);
  window.history.pushState({}, "", "/r/0482");
  ({ rerender } = render(<App />));
  await settle();
}
/** The server sends something new. */
async function change(view: View | Error) {
  server.view = view;
  rerender(<App />);
  await settle();
}
const heading = () => screen.getByRole("heading", { level: 1 }).textContent;
const button = (name: string) => screen.queryByRole<HTMLButtonElement>("button", { name });
async function press(name: string) {
  fireEvent.click(button(name)!);
  await settle();
}
const seat = () => ({ code: "0482", playerKey: getPlayerKey() });

describe("the lobby", () => {
  test("the host sees what to look up, the code, who's here, and Start", async () => {
    await open(room());
    expect(heading()).toBe("Uber Comfort from Test Road to Test Airport");
    screen.getByText("Open Uber, enter this route and stop at the price.");
    screen.getByText("Room code 0482");
    const people = screen.getAllByRole("listitem").map((person) => person.textContent);
    expect(people).toEqual(["Anathis phone", "Benlaptop", "Waiting for more"]);
    expect(button("Start the countdown")!.disabled).toBe(false);
  });

  test("nobody but the host sees Start and Remove", async () => {
    await open(room({ me: 1 }));
    screen.getByText("Waiting for Ana to start.");
    expect(button("Start the countdown")).toBeNull();
    expect(button("Remove someone")).toBeNull();
  });

  test("Start waits for a second device", async () => {
    await open(room({ count: 1 }));
    screen.getByText("Waiting for one more device.");
    expect(button("Start the countdown")!.disabled).toBe(true);
    await change(room());
    expect(screen.queryByText("Waiting for one more device.")).toBeNull();
    expect(button("Start the countdown")!.disabled).toBe(false);
  });

  test("two presses of Start make one call", async () => {
    const start = answers("rounds:start", () => new Promise(() => {}));
    await open(room());
    fireEvent.click(button("Start the countdown")!);
    await press("Start the countdown");
    expect(start).toHaveBeenCalledExactlyOnceWith(seat());
  });

  test("the host can remove someone, and not themselves", async () => {
    const remove = answers("rooms:removePlayer", { ok: true });
    await open(room({ count: 3 }));
    await press("Remove someone");
    // It moves to where "Remove someone" just was, so a double tap would start the round.
    expect(button("Start the countdown")!.disabled).toBe(true);
    expect(button("Remove Ana")).toBeNull();
    await press("Remove Cleo");
    expect(remove).toHaveBeenCalledExactlyOnceWith({ ...seat(), playerId: "player2" });
    await press("Done");
    expect(button("Remove Ben")).toBeNull();
    expect(button("Start the countdown")!.disabled).toBe(false);
  });

  test("removing the only guest ends removing, so the next one finds Start working", async () => {
    await open(room());
    await press("Remove someone");
    await change(room({ count: 1 }));
    await change(room());
    expect(button("Remove Ben")).toBeNull();
    expect(button("Start the countdown")!.disabled).toBe(false);
  });

  test("removing two people makes two calls, and each says by the name how it went", async () => {
    const remove = answers("rooms:removePlayer", () => new Promise(() => {}));
    await open(room({ count: 4 }));
    await press("Remove someone");
    await press("Remove Ben");
    await press("Remove Ben");
    remove.mockResolvedValueOnce({ problem: "Wait until this round ends." });
    await press("Remove Cleo");
    expect(remove.mock.calls.map(([args]) => args.playerId)).toEqual(["player1", "player2"]);
    expect(button("Remove Ben")!.getAttribute("aria-busy")).toBe("true");
    expect(screen.getByRole("alert").closest("li")!.textContent).toContain("Cleo");
  });

  test("the focus goes to the heading with the person it was on, and otherwise stays", async () => {
    await open(room({ count: 3 }));
    await press("Remove someone");
    button("Remove Cleo")!.focus();
    await change(room({ count: 2 }));
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 }));

    await change(room({ count: 3 }));
    button("Done")!.focus();
    await change(room({ count: 2 }));
    expect(document.activeElement).toBe(button("Done"));
  });

  test("a full room has no place left", async () => {
    await open(room({ count: 12 }));
    expect(screen.getAllByRole("listitem")).toHaveLength(12);
    expect(screen.queryByText("Waiting for more")).toBeNull();
  });

  test("a hotel's page opens in a new tab, and one we don't know says where it goes", async () => {
    await open(room({ target: HOTEL }));
    expect(heading()).toBe("Double room at Test Hotel, 12 Mar 2027 to 14 Mar 2027, 2 guests");
    const link = screen.getByRole("link", { name: "Open the hotel page" });
    expect(link.getAttribute("href")).toMatch(/^https:\/\/www\.booking\.com\/hotel\/xx\/test\.html\?.*checkin=2027-03-12/);
    expect([link.getAttribute("rel"), link.getAttribute("target")]).toEqual(["noopener noreferrer", "_blank"]);

    await change(room({ target: { ...HOTEL, app: "other", appName: "Test Stays", url: "https://stays.example/a" } as View["target"] }));
    screen.getByRole("link", { name: "Open the hotel page on stays.example" });
  });
});

describe("inviting", () => {
  // jsdom has neither, so a test adds what it needs.
  afterEach(() => {
    for (const name of ["clipboard", "share"]) Reflect.deleteProperty(navigator, name);
  });

  test("a laptop shows the link in words and as a QR code, and copies it", async () => {
    const writeText = vi.fn<Clipboard["writeText"]>(async () => {});
    Object.assign(navigator, { clipboard: { writeText } });
    await open(room());
    screen.getByText("localhost:3000/r/0482");
    await vi.waitFor(() => screen.getByRole("img", { name: "QR code that opens room 0482" }));
    await press("Copy the link");
    expect(writeText).toHaveBeenCalledWith("http://localhost:3000/r/0482");
    await pass(1_900);
    expect(button("Copied")).not.toBeNull();
    await pass(200);
    expect(button("Copy the link")).not.toBeNull();
  });

  test("a phone hands the link to its share sheet, and closing that is no failure", async () => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue(PHONE);
    const share = vi.fn<Navigator["share"]>(async () => { throw new DOMException("closed", "AbortError"); });
    Object.assign(navigator, { share });
    await open(room());
    expect(screen.queryByRole("img")).toBeNull();
    await press("Share the link");
    expect(share).toHaveBeenCalledWith({ title: "Same Second", url: "http://localhost:3000/r/0482" });
    expect(screen.queryByText("localhost:3000/r/0482")).toBeNull();
  });

  test("if a laptop's browser won't copy, it says so, each time", async () => {
    await open(room());
    await press("Copy the link");
    expect(screen.getByRole("alert").textContent).toBe("That didn’t work. Copy the link above yourself.");
    const writeText = vi.fn<Clipboard["writeText"]>(() => new Promise(() => {}));
    Object.assign(navigator, { clipboard: { writeText } });
    await press("Copy the link");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test("if the browser won't copy, the link shows so it can be copied by hand", async () => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue(PHONE);
    await open(room());
    expect(screen.queryByText("localhost:3000/r/0482")).toBeNull();
    await press("Copy the link");
    screen.getByText("localhost:3000/r/0482");
  });
});

describe("a host who's gone", () => {
  const gone = room({ me: 1, hostAwaySince: GO - 60_000 });

  test("someone else can take over after 30 seconds, and not before", async () => {
    const take = answers("rooms:takeHost", { ok: true });
    await open(gone);
    await pass(29_800);
    expect(button("Take over")).toBeNull();
    await pass(300);
    screen.getByText("Ana seems to have left. You can start the round.");
    expect(screen.queryByText("Waiting for Ana to start.")).toBeNull();
    button("Take over")!.focus();
    await press("Take over");
    expect(take).toHaveBeenCalledExactlyOnceWith(seat());
    await change(room({ me: 1, isHost: true }));
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 }));
  });

  test("the offer goes when they're back", async () => {
    await open(gone, GO);
    expect(button("Take over")).not.toBeNull();
    await change(room({ me: 1 }));
    expect(button("Take over")).toBeNull();
    screen.getByText("Waiting for Ana to start.");
  });

  test("someone who joined after the result is offered it too, and then gets the lobby, where Start is", async () => {
    const view = playing(["locked", "locked"], null, { state: "revealed", revealAt: GO + 30_000, playing: false }, { count: 3, me: 2 });
    await open(view, GO + 40_000);
    expect(heading()).toBe("You’re in the next round. Waiting for Ana to start it.");
    await change({ ...view, hostAwaySince: GO });
    expect(heading()).toBe("You’re in the next round.");
    screen.getByText("Ana seems to have left. You can start the round.");
    await press("Take over");
    await change({ ...view, isHost: true });
    expect(button("Start the countdown")).not.toBeNull();
    expect(button("Remove someone")).not.toBeNull();
  });
});

describe("a call that's refused or never arrives says so by its button", () => {
  const cases: [string, View, string, string[]][] = [
    ["rounds:start", room(), "Start the countdown",
      ["You need one more device to start.", "Only the host can start.", "This room has played 50 rounds. Start a new one."]],
    ["rooms:takeHost", room({ me: 1, hostAwaySince: GO - 120_000 }), "Take over", ["The host is still here."]],
    ["rooms:removePlayer", room(), "Remove Ben", ["Only the host can remove people."]],
  ];

  test.each(cases)("%s", async (name, view, label, problems) => {
    const call = answers(name, { ok: true });
    await open(view);
    if (label.startsWith("Remove")) await press("Remove someone");
    for (const problem of problems) {
      call.mockResolvedValueOnce({ problem });
      await press(label);
      expect(screen.getByRole("alert").textContent).toBe(problem);
    }
    call.mockRejectedValueOnce(new Error("offline"));
    await press(label);
    expect(screen.getByRole("alert").textContent).toBe(RETRY);
    await press(label);
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("the countdown", () => {
  const started = playing(["waiting", "waiting"]);
  const big = () => screen.getByRole("timer").textContent;

  test("counts 5 to 1 and turns to GO, by the server's clock and not the device's", async () => {
    clock.ahead = 7 * 60_000;
    await open(started, GO - 5_000);
    expect(heading()).toBe("Have the price on your screen.");
    const seen = [big()];
    for (let second = 0; second < 4; second++) {
      await pass(1_000);
      seen.push(big());
    }
    expect(seen).toEqual(["5", "4", "3", "2", "1"]);
    await pass(980);
    expect(document.querySelector(".scene.now")).toBeNull();
    await pass(40);
    expect(document.querySelector(".scene.now")).not.toBeNull();
    expect(heading()).toBe("GO90 seconds left");
  });

  test("a clock put back a little just after GO doesn't bring the countdown back", async () => {
    await open(started, GO - 1_000);
    await pass(1_020);
    expect(heading()).toBe("GO90 seconds left");
    clock.ahead += 250;
    await change(started);
    expect(heading()).toBe("GO90 seconds left");
  });

  test("a clock a moment behind never shows 6", async () => {
    await open(started, GO - 5_300);
    expect(big()).toBe("5");
  });

  test("shows no number until the server's time is known", async () => {
    clock.ready = false;
    await open(started, GO + 10_000);
    expect(heading()).toBe("Getting the time from the server.");
    expect(screen.queryByRole("timer")).toBeNull();
    clock.ready = true;
    await change(started);
    expect(heading()).toBe("80seconds left");
  });
});

describe("the screens where there's nothing to do", () => {
  const reveal = { state: "revealed", revealAt: GO + 30_000 } as const;
  const out = (why: "missing" | "late" | "unreadable" | "unconfirmed" | null, status = "out" as const) => ({ status, why });

  // Opening the page afresh at each of these is what a reload does.
  test.each<[string, View, number, string]>([
    ["my price is in", playing(["locked", "waiting", "sent"], { status: "locked" }), GO + 20_000, "Locked in. Waiting for Ben and Cleo."],
    ["someone else is out", playing(["locked", "out", "sending"], { status: "locked" }), GO + 95_000, "Locked in. Waiting for Cleo."],
    ["everyone's price is in", playing(["locked", "locked"], { status: "locked" }), GO + 20_000, "Locked in."],
    ["I sent nothing", playing(["waiting", "locked"]), END, "Time ran out before you sent a price."],
    ["my picture never arrived", playing(["sending", "locked"], { status: "sending" }), END, "Your screenshot arrived too late for this round."],
    ["my picture wasn't a price", playing(["waiting", "locked"], { status: "retake" }), END, "We couldn’t read your screenshot in time."],
    ["out: missing", playing(["out", "sent"], out("missing")), END, "Time ran out before you sent a price. Waiting for Ben."],
    ["out: late", playing(["out", "locked"], out("late")), END, "Your screenshot arrived too late for this round."],
    ["out: unreadable", playing(["out", "locked"], out("unreadable")), END, "We couldn’t read your screenshot in time."],
    ["out: unconfirmed", playing(["out", "locked"], out("unconfirmed")), END, "Time ran out before you locked your price in."],
    ["reading", playing(["sent", "waiting"], { status: "reading" }), GO + 20_000, "Reading your screenshot. Waiting for Ben."],
    ["watching", playing(["waiting", "waiting"], null, { playing: false }, { count: 3, me: 2 }), GO + 5_000,
      "This round started before you joined. You’re in the next one."],
    ["the round I watched is over", playing(["locked", "locked"], null, { ...reveal, playing: false }, { count: 3, me: 2 }), GO + 40_000,
      "You’re in the next round. Waiting for Ana to start it."],
    ["check yours", playing(["sent", "waiting"], { status: "check" }), GO + 20_000, "CheckYours"],
    ["the reveal", playing(["locked", "locked"], { status: "locked" }, reveal), GO + 29_000, "Reveal"],
  ])("%s", async (_, view, at, title) => {
    await open(view, at);
    expect(heading()).toBe(title);
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 }));
    expect(screen.queryAllByRole("button")).toEqual([]);
  });

  test("someone who waits for the next round sees what to look up, and nothing of this one's result", async () => {
    const view = playing(["locked", "locked"], null, { ...reveal, playing: false }, { count: 3, me: 2, target: HOTEL });
    await open(view, GO + 40_000);
    screen.getByText("Double room at Test Hotel, 12 Mar 2027 to 14 Mar 2027, 2 guests");
    screen.getByRole("link", { name: "Open the hotel page" });
    expect(document.querySelector(".card")).toBeNull();
  });

  describe("how long it can take", () => {
    const at = GO + 27_000;
    const line = () => document.querySelector(".how-long")?.textContent;

    test.each<[string, Parameters<typeof playing>[0], string]>([
      ["one person", ["locked", "waiting"], "Ben has 63 seconds left."],
      ["one whose picture isn't there yet", ["locked", "sending"], "Ben has 63 seconds left."],
      ["everyone", ["locked", "waiting", "sending"], "They have 63 seconds left."],
      ["one of those we wait for", ["locked", "waiting", "sent"], "Ben has 63 seconds left."],
      ["some of those we wait for", ["locked", "waiting", "sent", "waiting"], "Ben and Dan have 63 seconds left."],
      ["nobody: it's being read", ["locked", "sent"], ""],
      ["nobody: they're all done", ["locked", "locked", "out"], ""],
    ])("%s", async (_, statuses, sentence) => {
      await open(playing(statuses, { status: "locked" }), at);
      expect(line()).toBe(sentence);
    });

    test("counts down, isn't read out each second, and says nothing after the 90 seconds", async () => {
      await open(playing(["locked", "waiting"], { status: "locked" }), at);
      expect(document.querySelector(".how-long")!.closest("[aria-live], [role=status], [role=timer], output")).toBeNull();
      await pass(1_050);
      expect(line()).toBe("Ben has 62 seconds left.");
      await pass(61_000);
      expect(line()).toBe("Ben has 1 second left.");
      await pass(1_000);
      expect(line()).toBe("");
      expect(heading()).toBe("Locked in. Waiting for Ben.");
    });
  });

  test("a card is face down for each price that's in", async () => {
    await open(playing(["locked", "sent", "waiting"], { status: "locked" }), GO + 20_000);
    const cards = document.querySelectorAll(".card .side");
    expect([...cards].map((card) => card.className)).toEqual(["side back", "side open", "side open"]);
  });

  test("the next round puts everyone back on the countdown", async () => {
    await open(playing(["locked", "locked"], { status: "locked" }, reveal), GO + 40_000);
    const goAt = GO + 60_000;
    await change(playing(["waiting", "waiting"], null, { number: 2, goAt, captureEndsAt: goAt + 90_000 }));
    expect(heading()).toBe("Have the price on your screen.");
  });
});

describe("the tab's title", () => {
  const title = () => document.title.replace(" - Same Second", "");

  test("counts down, says GO until the price is in, and then names the room again", async () => {
    const view = playing(["waiting", "waiting"]);
    await open(view, GO - 5_000);
    const seen = [title()];
    for (let second = 0; second < 5; second++) {
      await pass(1_020);
      seen.push(title());
    }
    expect(seen).toEqual(["5", "4", "3", "2", "1", "GO"]);
    await press("Type the price instead");
    expect(title()).toBe("GO");
    for (const status of ["reading", "check"] as const) {
      await change(playing(["sent", "waiting"], { status }));
      expect(title()).toBe("GO");
    }
    await change(playing(["locked", "waiting"], { status: "locked" }));
    expect(title()).toBe("Room 0482");
  });

  test("also in a tab that's in the background, where nothing is drawn", async () => {
    vi.stubGlobal("requestAnimationFrame", () => 1);
    await open(playing(["waiting", "waiting"]), GO - 5_000);
    await pass(5_200);
    expect(title()).toBe("GO");
    vi.unstubAllGlobals();
  });

  test("says nothing of a round to someone who isn't in it", async () => {
    await open(playing(["waiting", "waiting"], null, { playing: false }, { count: 3, me: 2 }), GO - 3_000);
    expect(title()).toBe("Room 0482");
    await pass(4_000);
    expect(title()).toBe("Room 0482");
  });

  test("goes back to the room's when they're removed", async () => {
    answers("rooms:peek", { found: true, open: false, removed: true, kind: "ride", appName: "Uber" });
    await open(playing(["waiting", "waiting"]), GO + 5_000);
    expect(title()).toBe("GO");
    server.view = null;
    rerender(<App />);
    await settle();
    expect(title()).toBe("Room 0482");
  });
});

describe("a room that isn't there", () => {
  test("someone who was in it is told it has closed", async () => {
    answers("rooms:peek", { found: false });
    await open(room());
    server.view = null;
    rerender(<App />);
    await settle();
    expect(heading()).toBe("This room has closed.");
  });

  test("someone who wasn't is told the code is wrong", async () => {
    answers("rooms:peek", { found: false });
    server.view = null;
    window.history.pushState({}, "", "/r/0482");
    render(<App />);
    await settle();
    expect(heading()).toBe("No room has that code.");
  });
});

describe("being here", () => {
  const beats = () => server.calls["presence:heartbeat"]!;

  test("says so at once, every 10 seconds, and when the page is shown again", async () => {
    answers("presence:heartbeat", { sessionToken: "token1" });
    await open(room());
    expect(beats()).toHaveBeenCalledExactlyOnceWith({ ...seat(), sessionId: expect.any(String) });
    await pass(10_000);
    expect(beats()).toHaveBeenCalledTimes(2);
    fireEvent(document, new Event("visibilitychange"));
    await settle();
    expect(beats()).toHaveBeenCalledTimes(3);
  });

  test("a failed one is silent, and the next goes out", async () => {
    answers("presence:heartbeat", async () => { throw new Error("offline"); });
    await open(room());
    await pass(10_000);
    expect(beats()).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test("while one waits for a connection, no more pile up", async () => {
    answers("presence:heartbeat", () => new Promise(() => {}));
    await open(room());
    await pass(60_000);
    expect(beats()).toHaveBeenCalledTimes(1);
  });

  test("closing the page says goodbye, without the person's key", async () => {
    answers("presence:heartbeat", { sessionToken: "token1" });
    await open(room());
    fireEvent(window, new Event("pagehide"));
    const [url, body] = vi.mocked(navigator.sendBeacon).mock.calls[0]!;
    expect(url).toBe("https://test.invalid/api/mutation");
    expect(await readBlob(body as Blob)).toEqual(
      { path: "presence:disconnect", args: { sessionToken: "token1" }, format: "json" });
  });
});

async function readBlob(blob: Blob) {
  vi.useRealTimers(); // jsdom reads a file on a timer
  const text = await new Promise((done) => {
    const reader = new FileReader();
    reader.onload = () => done(reader.result);
    reader.readAsText(blob);
  });
  return JSON.parse(String(text));
}

describe("when the server fails to answer", () => {
  const failed = () => new Error("[CONVEX Q(rooms:view)] Server Error");

  test("the round stays on screen, with what was typed, and is asked for again", async () => {
    await open(playing(["waiting", "waiting"]), GO + 5_000);
    await press("Type the price instead");
    fireEvent.change(screen.getByLabelText("Price, as you see it"), { target: { value: "9,8" } });
    await change(failed());
    expect(screen.getByLabelText<HTMLInputElement>("Price, as you see it").value).toBe("9,8");

    server.view = playing(["waiting", "locked"]);
    await pass(500);
    expect(screen.getByLabelText<HTMLInputElement>("Price, as you see it").value).toBe("9,8");
    await press("Back");
    screen.getByText("locked in");
  });

  test("someone just arriving is asked for their name once it answers", async () => {
    answers("rooms:peek", { found: true, open: true, kind: "ride", appName: "Uber" });
    await open(failed());
    expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
    server.view = null;
    await pass(500);
    screen.getByLabelText("Your nickname");
  });

  test("after 15 seconds of nothing but failures, it says so", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {}); // React logs what was caught
    server.view = failed();
    window.history.pushState({}, "", "/r/0482");
    render(<Crash><App /></Crash>);
    for (let half = 0; half < 30; half++) await pass(500);
    expect(screen.queryByText("This screen stopped working.")).toBeNull();
    await pass(500);
    screen.getByText("This screen stopped working.");
  });
});
