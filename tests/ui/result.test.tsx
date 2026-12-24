// The room between two rounds, with the real result screen: who comes, who has gone, and starting the next.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { App } from "../../src/App";
import { getPlayerKey } from "../../src/lib/identity";
import type { View } from "../../src/room/Reveal";
import { gone, price, resultOf } from "../madeUp";
import { answers, GO, pass, playing, resetServer, server, settle } from "./room";

vi.mock("convex/react", async () => (await import("./room")).convexReact);
vi.mock("../../src/lib/convex", () => ({ convex: { url: "https://test.invalid" } }));
vi.mock("../../src/lib/serverClock", async () => (await import("./room")).serverClock);
vi.mock("../../src/room/Publish", () => ({ Publish: () => null }));

beforeEach(() => {
  vi.useFakeTimers({ now: GO + 40_000 });
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  Element.prototype.scrollIntoView = vi.fn<Element["scrollIntoView"]>(); // not in jsdom
  navigator.sendBeacon = vi.fn<Navigator["sendBeacon"]>(() => true);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
  resetServer();
  localStorage.clear();
});

/** Ana, the host, and Ben have played. `count` people are in the room now, seen by `me`. */
function after({ count = 2, me = 0, ...change }: { count?: number; me?: number } & Partial<View> = {}, result = resultOf([
  price("player0", 980000, { nickname: "Ana" }), price("player1", 1120000, { nickname: "Ben", device: "laptop" }),
])): View {
  const view = playing(["locked", "locked"], { status: "locked" }, { state: "revealed", revealAt: GO + 30_000, result }, { count, me });
  return { ...view, ...change };
}

let rerender: (ui: React.ReactElement) => void;
async function open(view: View, state: object | null = null) {
  server.view = view;
  window.history.pushState(state, "", "/r/0482");
  ({ rerender } = render(<App />));
  await pass(50);
}
async function change(view: View) {
  server.view = view;
  rerender(<App />);
  await settle();
}
const button = (name: string) => screen.queryByRole<HTMLButtonElement>("button", { name });
async function press(name: string) {
  fireEvent.click(button(name)!);
  await settle();
}
const seat = () => ({ code: "0482", playerKey: getPlayerKey() });
const heading = () => screen.getByRole("heading", { level: 1 }).textContent!.trim();
const words = () => document.body.textContent!;

describe("the host", () => {
  test("can remove someone who has left, with the lobby's list, and is told what the button does", async () => {
    const remove = answers("rooms:removePlayer", { ok: true });
    await open(after({ count: 3 }));
    screen.getByText("It starts 5 seconds after you press, for everyone.");
    expect(button("Remove Ben")).toBeNull();
    expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();
    await press("Remove someone");
    expect(vi.mocked(Element.prototype.scrollIntoView).mock.contexts).toEqual([screen.getByRole("list", { name: "Remove someone" })]);
    expect(button("Remove Ana")).toBeNull();
    await press("Remove Ben");
    expect(remove).toHaveBeenCalledExactlyOnceWith({ ...seat(), playerId: "player1" });
    await change(after({ count: 3, players: after({ count: 3 }).players.filter(p => p.nickname !== "Ben") }));
    await press("Done");
    expect(button("Remove Cleo")).toBeNull();
    expect(button("Run it again")!.disabled).toBe(false);
  });

  test("with nobody else left can't run it, and sees the code that lets someone in", async () => {
    await open(after());
    await press("Remove someone");
    await change(after({ count: 1 }));
    expect(button("Run it again")!.disabled).toBe(true);
    screen.getByText("Waiting for one more device.");
    screen.getByText("Room code 0482");
    expect(screen.queryByText("It starts 5 seconds after you press, for everyone.")).toBeNull();
    expect(button("Remove someone") ?? button("Done")).toBeNull();
    await change(after({ count: 2 }));
    expect(button("Run it again")!.disabled).toBe(false);
    expect(button("Remove Ben")).toBeNull(); // removing ended with the last one
  });

  test("nobody else sees any of that", async () => {
    await open(after({ me: 1, count: 3 }));
    for (const name of ["Run it again", "Remove someone"]) expect(button(name)).toBeNull();
    expect(words()).not.toContain("5 seconds");
  });
});

describe("someone who comes after the round has started", () => {
  test("is named under the result of the others", async () => {
    await open(after());
    expect(words()).not.toContain("next round");
    await change(after({ count: 3 }));
    expect(screen.getAllByRole("status").map(said => said.textContent)).toContain("Cleo is in the next round.");
    await change(after({ count: 4 }));
    screen.getByText("Cleo and Dan are in the next round.");
  });

  test("isn't named before the flip, when nothing else is said either", async () => {
    vi.setSystemTime(GO + 20_000);
    await open(after({ count: 3 }));
    expect(words()).not.toContain("Cleo");
  });
});

describe("a host who's gone", () => {
  test("can be taken over from, in the place where it said whom they wait for", async () => {
    const take = answers("rooms:takeHost", { ok: true });
    await open(after({ me: 1 }));
    screen.getByText("Waiting for Ana to run it again.");
    expect(button("Take over")).toBeNull();
    await change(after({ me: 1, hostAwaySince: GO }));
    screen.getByText("Ana seems to have left. You can run the next round.");
    expect(screen.queryByText("Waiting for Ana to run it again.")).toBeNull();
    await press("Take over");
    expect(take).toHaveBeenCalledExactlyOnceWith(seat());
  });
});

describe("one person with two devices", () => {
  const OWN = { onTheirOwn: true };
  const sameKind = resultOf([price("player0", 980000, { nickname: "Me" }), price("player1", 900000, { nickname: "Me too" })]);

  test("the page speaks of their devices, not of people", async () => {
    await open(after({ target: { kind: "ride", app: "uber", appName: "Uber", pickup: "A", dropoff: "B", option: "UberX" } }), OWN);
    expect(heading()).toBe("Book on your phone. You save ₦1,400.");
    screen.getByText("2 riders, so the other person sends you ₦4,900.");
  });

  test("two of the same kind are told apart", async () => {
    const players = after().players.map(p => ({ ...p, device: "phone" as const }));
    await open(after({ players }, sameKind), OWN);
    expect(heading()).toBe("Book on your other phone. You save ₦800.");
  });

  test("a device that sent nothing", async () => {
    await open(after({}, resultOf([price("player0", 980000, { nickname: "Ana" })], [{ ...gone("player1", "missing"), nickname: "Ben" }])), OWN);
    expect(words()).toContain("Your laptop didn’t send a price.");
  });

  test("what comes back in every round is said of the device", async () => {
    const history = [1, 2].map(number => ({ number, goAt: 1, kind: "different" as const, gapPct: 9 }));
    await open(after({ history, pattern: "Ben had the highest price in 3 of 3 rounds" }), OWN);
    expect(words()).toContain("Your laptop had the highest price in 3 of 3 rounds.");
  });

  test("a label is said of the device it was on", async () => {
    const labels = ["A label that is too long for its card"];
    await open(after({}, resultOf([price("player0", 980000), price("player1", 1120000, { nickname: "Ben", device: "laptop", labels })])), OWN);
    expect(words()).toContain("Your laptop’s screen said “A label that is too long for its card”.");
  });

  test.each<[string, View, object | null]>([
    ["an ordinary room", after({ me: 1 }), null],
    ["a third device in the round", { ...after({ me: 1, count: 3 }), round: { ...after().round!,
      statuses: [0, 1, 2].map(i => ({ playerId: `player${i}` as View["meId"], status: "locked" as const })) } }, OWN],
  ])("with %s, people have their names", async (_, view, state) => {
    await open(view, state);
    expect(heading()).toBe("Book on Ana’s phone. You save ₦1,400.");
  });
});
