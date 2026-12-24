import { cleanup, createEvent, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { App } from "../../src/App";
import { getPlayerKey } from "../../src/lib/identity";
import { ImageProblem, shrinkImage } from "../../src/lib/image";
import type { View } from "../../src/room/Reveal";
import { answered, answers, clock, END, given, GO, HOTEL, pass, playing, posted, resetServer, server, settle } from "./room";

vi.mock("convex/react", async () => (await import("./room")).convexReact);
vi.mock("../../src/lib/convex", () => ({ convex: { url: "https://test.invalid" } }));
vi.mock("../../src/lib/serverClock", async () => (await import("./room")).serverClock);
vi.mock("../../src/lib/image", () => ({ ImageProblem: class extends Error {}, shrinkImage: vi.fn<typeof shrinkImage>() }));
vi.mock("../../src/room/CheckYours", async () => (await import("./room")).standIn("CheckYours"));
vi.mock("../../src/room/TypePrice", async () => (await import("./room")).standIn("TypePrice"));

const RETRY = "That didn’t go through. Try again.";
const upload = vi.fn<typeof fetch>();
const ARRIVED = () => answered({ ok: true });

beforeEach(() => {
  vi.useFakeTimers({ now: GO });
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null); // jsdom can't draw
  vi.stubGlobal("fetch", upload);
  let made = 0;
  URL.createObjectURL = vi.fn<typeof URL.createObjectURL>(() => `blob:${++made}`);
  URL.revokeObjectURL = vi.fn<typeof URL.revokeObjectURL>();

  // Everything works until a test says otherwise.
  vi.mocked(shrinkImage).mockImplementation(async (file) => new Blob([file], { type: "image/jpeg" }));
  let attempt = 0;
  answers("capture:begin", async () => ({ entryId: "entry1", attempt: ++attempt }));
  upload.mockImplementation(async () => ARRIVED());
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  resetServer();
  localStorage.clear();
});

let rerender: (ui: React.ReactElement) => void;
async function open(view: View, at = GO + 10_000) {
  server.view = view;
  vi.setSystemTime(at);
  window.history.pushState({}, "", "/r/0482");
  ({ rerender } = render(<App />));
  await settle();
}
async function change(view: View) {
  server.view = view;
  rerender(<App />);
  await settle();
}
const heading = () => screen.getByRole("heading", { level: 1 }).textContent;
const button = (name: string) => screen.queryByRole("button", { name });
const picker = () => screen.getByLabelText("Your screenshot", { selector: "input" });
const file = (name = "price.png") => new File([name], name, { type: "image/png" });
async function choose(picture = file()) {
  fireEvent.change(picker(), { target: { files: [picture] } });
  await settle();
}
const problem = () => screen.queryByRole("alert")?.textContent;
const seat = () => ({ code: "0482", playerKey: getPlayerKey() });
/** An answer that arrives when the test says. */
function later<T>() {
  let arrive!: (value: T) => void;
  const answer = new Promise<T>((done) => (arrive = done));
  return { answer, arrive };
}

const nothingYet = playing(["waiting", "waiting"]);
const sent = playing(["sending", "waiting"], { status: "sending" });
const check = (attempt = 1) => playing(["sent", "waiting"], { status: "check", attempt });

// What /privacy says about hidden data and where to read it rests on these.
describe("what leaves the device", () => {
  test.each(["chosen", "pasted", "dropped"])("a %s picture is sent only as shrinkImage made it", async (how) => {
    const made = new Blob(["only pixels"], { type: "image/jpeg" });
    vi.mocked(shrinkImage).mockResolvedValue(made);
    await open(nothingYet);
    const data = { files: [file()], types: ["Files"] };
    if (how === "chosen") await choose();
    else {
      const event = how === "pasted" ? createEvent.paste(window) : createEvent.drop(window);
      Object.defineProperty(event, how === "pasted" ? "clipboardData" : "dataTransfer", { value: data });
      fireEvent(window, event);
      await settle();
    }
    expect(upload).toHaveBeenCalledTimes(1);
    expect(posted(upload.mock.calls[0]!).picture).toBe("only pixels");
  });

  test("the privacy page is one press away, without losing the round", async () => {
    await open(nothingYet);
    const link = screen.getByRole("link", { name: /^we delete the picture ?\(opens in a new tab\)$/ });
    expect(link.getAttribute("href")).toBe("/privacy");
    expect(link.getAttribute("target")).toBe("_blank");
  });
});

describe("the 90 seconds", () => {
  test("shows GO for 3 seconds, then what's left, and closes on time", async () => {
    await open(playing(["waiting", "locked"]), GO);
    expect(heading()).toBe("GO90 seconds left");
    screen.getByText("Go. Take your screenshot now.");
    await pass(2_950);
    expect(heading()).toBe("GO88 seconds left");
    await pass(100);
    expect(heading()).toBe("87seconds left");
    await pass(END - GO - 4_000);
    expect(heading()).toBe("1second left");
    await pass(1_000);
    expect(heading()).toBe("Time ran out before you sent a price.");
  });

  test("a clock put back a little just after the end doesn't bring the yellow screen back", async () => {
    await open(nothingYet, END - 1_000);
    await pass(1_020);
    expect(heading()).toBe("Time ran out before you sent a price. Waiting for Ben.");
    clock.ahead += 250;
    await change(nothingYet);
    expect(heading()).toBe("Time ran out before you sent a price. Waiting for Ben.");
  });

  test("names who reads the picture before one can be sent, and doesn't open the camera", async () => {
    await open(nothingYet);
    expect(document.querySelector(".send p")!.textContent)
      .toContain("Anthropic’s AI copies the price, and we delete the picture (opens in a new tab) an hour after the round.");
    expect(picker().hasAttribute("capture")).toBe(false);
    expect(server.calls["capture:begin"]).not.toHaveBeenCalled();
    expect(upload).not.toHaveBeenCalled();
  });

  test.each([1, 2])("says what to look up and how, for someone who hasn't opened it yet (round %i)", async (number) => {
    await open(playing(["waiting", "waiting"], null, { number }));
    screen.getByText("Uber Comfort from Test Road to Test Airport");
    screen.getByText("Open Uber, enter this route and stop at the price.");
    await change(playing(["waiting", "waiting"], null, { number }, { target: HOTEL }));
    screen.getByText("Double room at Test Hotel, 12 Mar 2027 to 14 Mar 2027, 2 guests");
    expect(screen.getByRole("link", { name: "Open the hotel page" }).getAttribute("target")).toBe("_blank");
  });

  test("says how everyone is doing", async () => {
    await open(playing(["waiting", "sending", "sent", "locked", "out"]));
    expect(screen.getAllByRole("listitem").map((person) => person.textContent)).toEqual(
      ["Anawaiting", "Bensending", "Cleosent", "Danlocked in", "Person 5out of time"]);
  });
});

describe("sending a screenshot", () => {
  test("shrinks it, says it's coming and sends it, by a call of its own", async () => {
    await open(nothingYet);
    await choose();
    expect(server.calls["capture:begin"]).toHaveBeenCalledExactlyOnceWith(seat());
    expect(posted(upload.mock.calls[0]!)).toEqual({
      url: "https://test.invalid/api/mutation", path: "capture:send",
      args: { entryId: "entry1", attempt: 1, playerKey: getPlayerKey() }, picture: "price.png",
    });
  });

  test("the answer to the upload can come before the round says so, and the screen stays where it is", async () => {
    await open(nothingYet);
    await choose();
    await change(sent);
    expect(heading()).toBe("Reading your screenshot. Waiting for Ben.");
    await change(playing(["sent", "waiting"], { status: "reading" }));
    expect(heading()).toBe("Reading your screenshot. Waiting for Ben.");
  });

  test("the button says so from the first moment, then the screen changes", async () => {
    answers("capture:begin", () => new Promise(() => {}));
    await open(nothingYet);
    await choose();
    expect(button("Sending your screenshot")).not.toBeNull();
    await change(sent);
    expect(heading()).toBe("Reading your screenshot. Waiting for Ben.");
  });

  test.each<[string, () => void, string]>([
    ["it isn't a picture", () => vi.mocked(shrinkImage).mockRejectedValueOnce(new ImageProblem("Not a picture.")), "Not a picture."],
    ["the round is over", () => server.calls["capture:begin"]!.mockResolvedValueOnce({ problem: "Time is up." }), "Time is up."],
    ["the first call never arrives", () => server.calls["capture:begin"]!.mockRejectedValueOnce(new Error("offline")), RETRY],
    ["the upload is refused", () => upload.mockResolvedValueOnce(Response.json({ code: "Busy" }, { status: 500 })), RETRY],
    ["the upload breaks", () => upload.mockRejectedValueOnce(new TypeError("offline")), RETRY],
    ["the server turns it away", () => upload.mockResolvedValueOnce(answered({ problem: "Not here." })), "Not here."],
    ["the server throws", () => upload.mockResolvedValueOnce(Response.json({ status: "error", errorMessage: "Server Error" }, { status: 560 })), RETRY],
    ["the answer can't be read", () => upload.mockResolvedValueOnce(new Response("")), RETRY],
  ])("when %s it says so, and another can be sent", async (_, goWrong, sentence) => {
    goWrong();
    await open(nothingYet);
    await choose();
    expect(problem()).toBe(sentence);
    expect(button("Choose your screenshot")).not.toBeNull();
    await choose();
    expect(problem()).toBeUndefined();
    expect(posted(upload.mock.lastCall!)).toMatchObject({ path: "capture:send", picture: "price.png" });
  });

  test.each([
    ["a failure", new Response("", { status: 500 })],
    ["a refusal", answered({ problem: "Not here." })],
    ["a success", ARRIVED()],
  ])("a second picture replaces the first, and %s that arrives late for the first changes nothing", async (_, late) => {
    const [first, second] = [later<Response>(), later<Response>()];
    upload.mockReturnValueOnce(first.answer).mockReturnValueOnce(second.answer);
    await open(nothingYet);
    await choose(file("one.png"));
    await change(sent);
    await choose(file("two.png"));
    expect(upload.mock.calls.map(([, options]) => options!.signal!.aborted)).toEqual([true, false]);

    first.arrive(late);
    await settle();
    expect(problem()).toBeUndefined();
    expect(heading()).toBe("Reading your screenshot. Waiting for Ben."); // still sending the second

    second.arrive(ARRIVED());
    await settle();
    expect(upload.mock.calls.map(call => posted(call).args.attempt)).toEqual([1, 2]);
    expect(problem()).toBeUndefined();
  });

  test("one still on its way when a round stops waiting for it is given up", async () => {
    upload.mockImplementationOnce((_, options) => new Promise((_done, fail) =>
      options!.signal!.addEventListener("abort", () => fail(new DOMException("aborted", "AbortError")))));
    await open(nothingYet, GO);
    await choose();
    await pass(109_000);
    expect(upload.mock.calls[0]![1]!.signal!.aborted).toBe(false);
    await pass(2_000);
    expect(upload.mock.calls[0]![1]!.signal!.aborted).toBe(true);
  });

  test("leaving the round stops the one on its way", async () => {
    upload.mockReturnValueOnce(new Promise(() => {}));
    await open(nothingYet);
    await choose();
    cleanup();
    expect(upload.mock.calls[0]![1]!.signal!.aborted).toBe(true);
  });

  test("when a network has sent too many, the price can be typed at once, and the reason is shown", async () => {
    upload.mockResolvedValueOnce(answered({ problem: "Too many pictures came from your network. Type the price instead." }));
    await open(nothingYet);
    await choose();
    await change(playing(["sent", "waiting"], { status: "check", aiDown: true, confirmBy: END }));
    expect(heading()).toBe("CheckYours");
    expect(problem()).toBe("Too many pictures came from your network. Type the price instead.");
  });

  test("a second file that isn't a picture is refused, and the first still gets there", async () => {
    const first = later<Response>();
    upload.mockReturnValueOnce(first.answer);
    await open(nothingYet);
    await choose(file("one.png"));
    await change(sent);
    vi.mocked(shrinkImage).mockRejectedValueOnce(new ImageProblem("Not a picture."));
    await choose(file("notes.pdf"));
    expect(problem()).toBe("Not a picture.");
    expect(heading()).toBe("Reading your screenshot. Waiting for Ben.");
    expect(upload.mock.calls[0]![1]!.signal!.aborted).toBe(false);

    first.arrive(ARRIVED());
    await settle();
    expect(upload).toHaveBeenCalledOnce();
    expect(heading()).toBe("Reading your screenshot. Waiting for Ben.");
  });

  test("a first one that comes back as no price screen is newer news than a second file that was refused", async () => {
    await open(nothingYet);
    await choose(file("one.png"));
    await change(sent);
    vi.mocked(shrinkImage).mockRejectedValueOnce(new ImageProblem("Not a picture."));
    await choose(file("notes.pdf"));
    await change(playing(["sent", "waiting"], { status: "reading" }));
    expect(problem()).toBe("Not a picture.");
    await change(playing(["waiting", "waiting"], { status: "retake" }));
    expect(problem()).toBe("That doesn’t look like a price screen. Send another.");

    vi.mocked(shrinkImage).mockRejectedValueOnce(new ImageProblem("Not a picture."));
    await choose(file("notes.pdf"));
    expect(problem()).toBe("Not a picture.");
  });

  test("the server's own reason for turning a picture away isn't lost to the general one", async () => {
    // The answer and the new state of things arrive together, and the answer is handled first.
    upload.mockResolvedValueOnce(answered({ problem: "That picture is too big." }));
    await open(nothingYet);
    await choose();
    await change(playing(["waiting", "waiting"], { status: "retake" }));
    expect(problem()).toBe("That picture is too big.");
  });

  test("the line about the second one goes after 8 seconds, so it doesn't sit above the first one's price", async () => {
    await open(check());
    vi.mocked(shrinkImage).mockRejectedValueOnce(new ImageProblem("Not a picture."));
    await choose(file("notes.pdf"));
    await pass(7_900);
    expect(problem()).toBe("Not a picture.");
    await pass(200);
    expect(problem()).toBeUndefined();
    expect(heading()).toBe("CheckYours");
  });

  test("on the yellow screen, where it says what to do next, it stays", async () => {
    vi.mocked(shrinkImage).mockRejectedValueOnce(new ImageProblem("Not a picture."));
    await open(nothingYet);
    await choose(file("notes.pdf"));
    await pass(20_000);
    expect(problem()).toBe("Not a picture.");
  });

  test("a picker answered after the time is up says so, and does nothing to the one on its way", async () => {
    const first = later<Response>();
    upload.mockReturnValueOnce(first.answer);
    await open(nothingYet, END - 1_000);
    await choose(file("one.png"));
    await change(sent);
    await pass(1_100);
    await choose(file("two.png"));
    expect(shrinkImage).toHaveBeenCalledTimes(1);
    expect(problem()).toBe("The 90 seconds are up. Your earlier screenshot still counts.");
    first.arrive(ARRIVED());
    await settle();
    expect(upload).toHaveBeenCalledOnce();
    expect(upload.mock.calls[0]![1]!.signal!.aborted).toBe(false);
  });

  test("a picker answered after the time is up, with nothing sent before, says so for 8 seconds", async () => {
    await open(nothingYet, END - 1_000);
    await pass(1_100);
    expect(problem()).toBeUndefined();
    await choose();
    expect(shrinkImage).not.toHaveBeenCalled();
    expect(heading()).toBe("Time ran out before you sent a price. Waiting for Ben.");
    expect(problem()).toBe("The 90 seconds are up.");
    await pass(8_100);
    expect(problem()).toBeUndefined();
  });

  test("a picker answered once the price is in, with time left, does nothing", async () => {
    await open(playing(["locked", "waiting"], { status: "locked" }));
    await choose();
    expect(shrinkImage).not.toHaveBeenCalled();
    expect(problem()).toBeUndefined();
  });

  test("the choice is emptied each time, or a browser would ignore the same picture chosen twice", async () => {
    await open(nothingYet);
    const emptied = vi.spyOn(picker() as HTMLInputElement, "value", "set");
    await choose();
    expect(emptied).toHaveBeenCalledWith("");
  });

  test("a picture that isn't a price screen is asked for again, until the next is on its way", async () => {
    await open(playing(["waiting", "waiting"], { status: "retake" }));
    expect(problem()).toBe("That doesn’t look like a price screen. Send another.");
    answers("capture:begin", () => new Promise(() => {}));
    await choose();
    expect(problem()).toBeUndefined();
  });

  test("what the server says about a refused picture is shown, not that it isn't a price screen", async () => {
    upload.mockResolvedValueOnce(answered({ problem: "That picture is too big." }));
    await open(nothingYet);
    await choose();
    await change(playing(["waiting", "waiting"], { status: "retake" }));
    expect(problem()).toBe("That picture is too big.");
  });

  test("after a reload the one on its way is lost, so the button is back", async () => {
    await open(sent);
    expect(heading()).toBe("80seconds left");
    expect(button("Choose your screenshot")).not.toBeNull();
  });
});

describe("pasting and dropping on the page", () => {
  const paste = async (picture: File) => {
    fireEvent.paste(document.body, { clipboardData: { files: [picture] } });
    await settle();
  };

  test("sends the picture", async () => {
    await open(nothingYet);
    await paste(file());
    expect(upload).toHaveBeenCalledTimes(1);
    fireEvent.drop(document.body, { dataTransfer: { files: [file()] } });
    await settle();
    expect(upload).toHaveBeenCalledTimes(2);
  });

  test("sends nothing once the time is up, says so, and a dropped file still doesn't replace the page", async () => {
    await open(check(), END + 1_000);
    await paste(file());
    expect(problem()).toBe("The 90 seconds are up. Your earlier screenshot still counts.");
    const drop = createEvent.drop(document.body, { dataTransfer: { files: [file()] } });
    fireEvent(document.body, drop);
    await settle();
    expect(server.calls["capture:begin"]).not.toHaveBeenCalled();
    expect(drop.defaultPrevented).toBe(true);
  });

  test("words copied with a picture go into the box they're pasted in, and anywhere else the picture is sent", async () => {
    await open(nothingYet);
    const both = { files: [file()], types: ["text/plain", "Files"], getData: () => "€12.40" };
    const box = document.body.appendChild(document.createElement("input"));
    const pasted = createEvent.paste(box, { clipboardData: both });
    fireEvent(box, pasted);
    await settle();
    expect(pasted.defaultPrevented).toBe(false);
    expect(shrinkImage).not.toHaveBeenCalled();

    // Only a picture: the box has no use for it.
    fireEvent.paste(box, { clipboardData: { files: [file()], types: ["Files"], getData: () => "" } });
    await settle();
    expect(shrinkImage).toHaveBeenCalledTimes(1);
    box.type = "radio";
    fireEvent.paste(box, { clipboardData: both });
    await settle();
    expect(shrinkImage).toHaveBeenCalledTimes(2);
    box.remove();
  });

  test("pasting words into a box is left alone", async () => {
    await open(nothingYet);
    const event = createEvent.paste(document.body, { clipboardData: { files: [] } });
    fireEvent(document.body, event);
    expect(event.defaultPrevented).toBe(false);
  });
});

describe("typing the price", () => {
  test("goes to the server, and going back shows the clock again", async () => {
    const type = answers("capture:typeInstead", { ok: true });
    await open(nothingYet);
    fireEvent.click(button("Type the price instead")!);
    await settle();
    expect(heading()).toBe("TypePrice");
    await given.TypePrice.onSend({ priceText: "€12.40" });
    expect(type).toHaveBeenCalledExactlyOnceWith({ ...seat(), edits: { priceText: "€12.40" } });

    given.TypePrice.onBack();
    await settle();
    expect(heading()).toBe("80seconds left");
  });

  test("knows when time runs out, which depends on what became of the picture", async () => {
    await open(nothingYet);
    fireEvent.click(button("Type the price instead")!);
    await settle();
    expect(given.TypePrice.confirmBy).toBe(END);
    await change(playing(["waiting", "waiting"], { status: "retake" }));
    expect(given.TypePrice.confirmBy).toBe(END);

    const first = later<Response>();
    upload.mockReturnValueOnce(first.answer);
    await choose();
    await change(sent);
    expect(given.TypePrice.confirmBy).toBe(END + 20_000); // the server waits that long for it to arrive
    await change(playing(["sent", "waiting"], { status: "reading" }));
    expect(given.TypePrice.confirmBy).toBeNull(); // the reading brings its own
    await pass(END - GO);
    expect(given.TypePrice.confirmBy).toBe(END + 80_000); // or else the end of everything
    await change(playing(["sent", "waiting"], { status: "check", confirmBy: END + 5_000 }));
    expect(heading()).toBe("TypePrice");
    expect(given.TypePrice.confirmBy).toBe(END + 5_000);
  });

  test("is offered after 8 seconds of reading", async () => {
    await open(playing(["sent", "locked"], { status: "reading" }));
    await pass(7_900);
    expect(button("Type it instead")).toBeNull();
    await pass(200);
    fireEvent.click(button("Type it instead")!);
    await settle();
    expect(heading()).toBe("TypePrice");
    await change(playing(["locked", "locked"], { status: "locked" }));
    expect(heading()).toBe("Locked in.");
  });
});

describe("checking what was read", () => {
  test("shows the picture that was read, and locks in that attempt", async () => {
    const confirm = answers("capture:confirm", { ok: true });
    await open(nothingYet);
    await choose();
    await change(check());
    expect(given.CheckYours).toMatchObject({ shot: "blob:1", mine: { attempt: 1 } });
    await given.CheckYours.onConfirm({ option: "Comfort" });
    expect(confirm).toHaveBeenCalledExactlyOnceWith(
      { entryId: "entry1", playerKey: getPlayerKey(), attempt: 1, edits: { option: "Comfort" } });
  });

  test("never shows one picture next to what was read from another", async () => {
    await open(nothingYet);
    await choose();
    await choose();
    await change(check(1));
    expect(given.CheckYours.shot).toBeNull();
    await change(check(2));
    expect(given.CheckYours.shot).toBe("blob:2");
  });

  test("after a reload there's no picture to show", async () => {
    await open(check());
    expect(given.CheckYours.shot).toBeNull();
  });

  test("another picture can be sent until the time is up, and a failure is said there", async () => {
    await open(check(), END - 1_000);
    answers("capture:begin", { entryId: "entry1", attempt: 2 });
    const click = vi.spyOn(picker(), "click");
    given.CheckYours.onSendAnother();
    expect(click).toHaveBeenCalled();
    upload.mockRejectedValueOnce(new TypeError("offline"));
    await choose();
    expect(problem()).toBe(RETRY);
    await pass(1_100);
    expect(given.CheckYours.onSendAnother).toBeNull();
  });

  test("another picture is said to be on its way as soon as it's picked, until the server has answered", async () => {
    await open(check());
    expect(given.CheckYours.sending).toBe(false);
    const small = later<Blob>();
    vi.mocked(shrinkImage).mockReturnValueOnce(small.answer);
    const answer = later<{ problem: string }>();
    answers("capture:begin", () => answer.answer);
    await choose();
    expect(server.calls["capture:begin"]).not.toHaveBeenCalled();
    expect(given.CheckYours.sending).toBe(true);
    small.arrive(new Blob(["small"]));
    await settle();
    expect(server.calls["capture:begin"]).toHaveBeenCalledOnce();
    expect(given.CheckYours).toMatchObject({ sending: true, mine: { attempt: 1 } });
    expect(problem()).toBeUndefined();

    answer.arrive({ problem: "Slow down. Try again in a moment." });
    await settle();
    expect(given.CheckYours.sending).toBe(false);
    expect(problem()).toBe("Slow down. Try again in a moment.");
  });

  test("a picture is let go once it's replaced, and when the page closes", async () => {
    await open(nothingYet);
    await choose();
    await choose();
    expect(vi.mocked(URL.revokeObjectURL).mock.calls).toEqual([["blob:1"]]);
    cleanup();
    expect(vi.mocked(URL.revokeObjectURL).mock.calls).toEqual([["blob:1"], ["blob:2"]]);
  });
});
