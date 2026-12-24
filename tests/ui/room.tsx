// A stand-in for the server, for tests of the room's screens. Everything in here is made up.
import { act } from "@testing-library/react";
import { getFunctionName, type FunctionReference } from "convex/server";
import { vi } from "vitest";
import type { View } from "../../src/room/Reveal";

export const GO = Date.parse("2026-12-23T09:00:00Z");
export const END = GO + 90_000;

type Round = NonNullable<View["round"]>;
type Mine = NonNullable<Round["mine"]>;
type Status = Round["statuses"][number]["status"];

type Call = (args: Record<string, unknown>) => Promise<unknown>;
export const server = {
  view: undefined as View | null | undefined | Error,
  connected: true,
  calls: {} as Record<string, ReturnType<typeof vi.fn<Call>>>,
};

/** What the server answers to a call, such as "rooms:join". Until told, it accepts everything. */
export function answers(name: string, answer: Call | object) {
  const fn = vi.fn<Call>(typeof answer === "function" ? answer as Call : async () => answer);
  server.calls[name] = fn;
  return fn;
}

export function resetServer() {
  Object.assign(server, { view: undefined, connected: true, calls: {} });
  Object.assign(clock, { ready: true, ahead: 0 });
}

/** The device's clock is `ahead` of the server's by this many milliseconds. */
export const clock = { ready: true, ahead: 0 };
const now = () => Date.now() - clock.ahead;

/** Takes the place of "src/lib/serverClock". */
export const serverClock = { useServerNow: () => ({ now, ready: clock.ready }) };

/** Takes the place of a screen that has tests of its own. What it was given last is in `given`. */
export const given: Record<string, any> = {};
export const standIn = (name: string) => ({
  [name]: (props: object) => {
    given[name] = props;
    return <main><h1>{name}</h1></main>;
  },
});

/** Takes the place of "convex/react". */
export const convexReact = {
  useQueries: (asked: object) => Object.fromEntries(Object.keys(asked).map(key => [key, server.view])),
  useConvexConnectionState: () => ({ isWebSocketConnected: server.connected }),
  useMutation: (reference: FunctionReference<"mutation">) => mutation(getFunctionName(reference)),
};

/** What a call over HTTP asked for: the mutation, its arguments, and the picture among them, as text. */
export function posted([url, options]: Parameters<typeof fetch>) {
  const { path, args: [{ bytes, ...args }] } = JSON.parse(options!.body as string);
  return { url, path, args, picture: atob(bytes.$bytes) };
}
/** The answer to one, as Convex words it. */
export const answered = (value: object) => Response.json({ status: "success", value });

const mutations = new Map<string, Call>();
function mutation(name: string): Call {
  // The same function every time, as Convex promises.
  if (!mutations.has(name)) mutations.set(name, args => (server.calls[name] ?? answers(name, { ok: true }))(args));
  return mutations.get(name)!;
}

const NAMES = ["Ana", "Ben", "Cleo", "Dan"];
const id = (i: number) => `player${i}` as View["meId"];

/** A room of `count` people seen by `me`, 0 being the host. */
export function room({ count = 2, me = 0, ...change }: { count?: number; me?: number } & Partial<View> = {}): View {
  return {
    code: "0482", isSample: true, isHost: me === 0, meId: id(me), hostAwaySince: null,
    target: { kind: "ride", app: "uber", appName: "Uber", pickup: "Test Road", dropoff: "Test Airport", option: "Comfort" },
    players: Array.from({ length: count }, (_, i) => ({
      playerId: id(i), nickname: NAMES[i] ?? `Person ${i + 1}`, device: i % 2 ? "laptop" as const : "phone" as const,
      isHost: i === 0, here: true,
    })),
    round: null, history: [], pattern: null, ...change,
  } as View;
}

export const HOTEL: View["target"] = {
  kind: "hotel", app: "booking", appName: "Booking.com", url: "https://www.booking.com/hotel/xx/test.html",
  hotelName: "Test Hotel", checkIn: "2027-03-12", checkOut: "2027-03-14", guests: 2, option: "Double room",
};

/** The same room in a round. `statuses` are everyone's, in order. */
export function playing(statuses: Status[], mine: Partial<Mine> | null = null, change: Partial<Round> = {}, who: Parameters<typeof room>[0] = {}): View {
  const round = {
    number: 1, state: "running", goAt: GO, captureEndsAt: END, revealAt: null, playing: true, result: null,
    statuses: statuses.map((status, i) => ({ playerId: id(i), status })),
    mine: mine && { entryId: "entry1", attempt: 1, status: "sending", why: null, confirmBy: null, raw: null, entry: null, ...mine },
    ...change,
  } as Round;
  return room({ count: statuses.length, ...who, round });
}

export const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
/** Lets answers that are already there arrive. */
export const settle = () => pass(0);
