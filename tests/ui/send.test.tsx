// Two pictures at once: every order in which their steps can finish, against the server's own rule for attempts.
import { AsyncLocalStorage } from "node:async_hooks";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { ImageProblem, shrinkImage } from "../../src/lib/image";
import { useSend } from "../../src/room/useSend";
import { answered, answers, posted, resetServer } from "./room";

vi.mock("convex/react", async () => (await import("./room")).convexReact);
vi.mock("../../src/lib/convex", () => ({ convex: { url: "https://test.invalid" } }));
vi.mock("../../src/lib/image", () => ({ ImageProblem: class extends Error {}, shrinkImage: vi.fn<typeof shrinkImage>() }));

type Pick = "A" | "B"; // B is picked after A, and before anything has happened to A
const RETRY = "That didn’t go through. Try again.";
const STEPS = 3; // shrink, begin, upload

const sender = new AsyncLocalStorage<Pick>(); // which picture a call is about
let row: { attempt: number; picture: Pick | null }; // what the server holds for this person
let accepted: Pick[];
let waiting: Record<Pick, (() => void)[]>; // steps that have been asked for and not answered

/** Something that happens, and is answered, only once the test says so. */
function step<T>(happen: (pick: Pick) => T, signal?: AbortSignal | null) {
  const pick = sender.getStore()!;
  return new Promise<T>((done, fail) => {
    signal?.addEventListener("abort", () => fail(new DOMException("aborted", "AbortError")));
    waiting[pick].push(() => {
      try { done(happen(pick)); } catch (error) { fail(error); }
    });
  });
}
const next = (pick: Pick) => act(async () => { waiting[pick].shift()?.(); });

/** Every order of `a` steps of A and `b` steps of B, such as "ABBAABAB". */
function orders(a: number, b: number): string[] {
  if (a + b === 0) return [""];
  return [...(a ? orders(a - 1, b).map(rest => `A${rest}`) : []), ...(b ? orders(a, b - 1).map(rest => `B${rest}`) : [])];
}

let wrong: { shrink?: Error; begin?: Error | { problem: string }; upload?: Error }; // what goes wrong for B...
let lostA: boolean; // ...whether A's upload is lost on the way
let refusesA: string | null; // ...and what the server says instead of taking A

beforeEach(() => {
  [row, accepted, waiting, wrong, lostA, refusesA] = [{ attempt: 0, picture: null }, [], { A: [], B: [] }, {}, false, null];
  let made = 0;
  URL.createObjectURL = vi.fn<typeof URL.createObjectURL>(() => `blob:${++made}`);
  URL.revokeObjectURL = vi.fn<typeof URL.revokeObjectURL>();
  vi.mocked(shrinkImage).mockImplementation(() => step(pick => {
    if (pick === "B" && wrong.shrink) throw wrong.shrink;
    return new Blob([pick], { type: "image/jpeg" });
  }));
  answers("capture:begin", () => step(pick => {
    if (pick === "B" && wrong.begin instanceof Error) throw wrong.begin;
    if (pick === "B" && wrong.begin) return wrong.begin;
    accepted.push(pick);
    row = { attempt: row.attempt + 1, picture: null };
    return { entryId: "entry1", attempt: row.attempt };
  }));
  vi.stubGlobal("fetch", vi.fn<typeof fetch>((...call) => step(pick => {
    if (pick === "A" && lostA) throw new TypeError("offline");
    if (pick === "A" && refusesA) return answered({ problem: refusesA });
    if (pick === "B" && wrong.upload) throw wrong.upload;
    const { args, picture } = posted(call);
    if (args.attempt === row.attempt && !row.picture) row.picture = picture as Pick; // even if nobody waits for the answer
    return answered({ ok: true });
  }, call[1]!.signal)));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  resetServer();
});

function sendBoth() {
  const hook = renderHook(() => useSend({ code: "0482", playerKey: "key" }, null));
  for (const pick of ["A", "B"] as const) {
    act(() => sender.run(pick, () => void hook.result.current.send(new File([], pick))));
  }
  return hook;
}

test.each<{ name: string; goesWrong: typeof wrong; wins: Pick | null; says: string | null }>([
  { name: "both are fine", goesWrong: {}, wins: "B", says: null },
  { name: "B isn't a picture", goesWrong: { shrink: new ImageProblem("Not a picture.") }, wins: "A", says: "Not a picture." },
  { name: "the server refuses B", goesWrong: { begin: { problem: "Too late." } }, wins: "A", says: "Too late." },
  { name: "B's first call never arrives", goesWrong: { begin: new Error("offline") }, wins: "A", says: RETRY },
  // Nothing to go back to: the server let go of A when it accepted B.
  { name: "B is accepted, then lost on the way", goesWrong: { upload: new TypeError("offline") }, wins: null, says: RETRY },
])("$name: in every order, the newest one the server accepted wins", async ({ goesWrong, wins, says }) => {
  wrong = goesWrong;
  for (const order of orders(STEPS, STEPS)) {
    row = { attempt: 0, picture: null };
    accepted = [];
    waiting = { A: [], B: [] };
    const { result, unmount } = sendBoth();
    for (const pick of order) await next(pick as Pick);
    for (let i = 0; i < STEPS; i++) for (const pick of ["A", "B"] as const) await next(pick); // whatever is left

    const { sending, problem, shot } = result.current;
    expect({ order, wins: row.picture, sending, problem, shown: shot!.attempt, last: accepted.at(-1) }).toEqual(
      { order, wins, sending: false, problem: says, shown: row.attempt, last: wins ?? "B" }); // no older one after B
    unmount();
  }
});

test("the older one being lost is no news while the newer one is under way", async () => {
  lostA = true;
  const { result } = sendBoth();
  for (let i = 0; i < STEPS; i++) await next("A");
  expect(result.current).toMatchObject({ sending: true, problem: null });
  for (let i = 0; i < STEPS; i++) await next("B");
  expect(row.picture).toBe("B");
  expect(result.current).toMatchObject({ sending: false, problem: null });
});

test("a picture picked in one round never goes into the next", async () => {
  const { unmount } = sendBoth();
  unmount();
  for (let i = 0; i < STEPS; i++) for (const pick of ["A", "B"] as const) await next(pick);
  expect(accepted).toEqual([]);
});

describe("the round knows before the upload's own answer comes", () => {
  type Mine = Parameters<typeof useSend>[1];
  function sendOne() {
    const seat = { code: "0482", playerKey: "key" };
    const hook = renderHook(({ mine }: { mine: Mine }) => useSend(seat, mine), { initialProps: { mine: null as Mine } });
    const pick = (name: Pick) => act(() => sender.run(name, () => void hook.result.current.send(new File([], name))));
    const shows = (attempt: number, status: NonNullable<Mine>["status"]) => hook.rerender({ mine: { attempt, status } });
    return { result: hook.result, pick, shows };
  }

  test("a picture that has been read is no longer on its way", async () => {
    const { result, pick, shows } = sendOne();
    pick("A");
    await next("A");
    await next("A"); // accepted, and the upload is under way
    shows(1, "sending");
    expect(result.current.sending).toBe(true);
    shows(1, "check");
    expect(result.current.sending).toBe(false);
    await next("A");
    expect(result.current).toMatchObject({ sending: false, problem: null });
  });

  test("but the next one is, from the moment it's picked", async () => {
    const { result, pick, shows } = sendOne();
    pick("A");
    for (let i = 0; i < STEPS; i++) await next("A");
    shows(1, "check");
    pick("B");
    expect(result.current.sending).toBe(true);
    await next("B");
    await next("B");
    expect(result.current.sending).toBe(true); // accepted, and the round still shows the first
    shows(2, "sending");
    expect(result.current.sending).toBe(true);
    shows(2, "reading");
    expect(result.current.sending).toBe(false);
  });

  test("an answer that got lost is no news once the picture is there", async () => {
    for (const status of ["reading", "check", "retake", "locked"] as const) {
      [row, accepted, waiting, lostA] = [{ attempt: 0, picture: null }, [], { A: [], B: [] }, true];
      const { result, pick, shows } = sendOne();
      pick("A");
      for (let i = 0; i < STEPS; i++) await next("A");
      shows(1, "sending");
      expect(result.current.problem).toBe(RETRY); // as far as anyone knows it never arrived
      shows(1, status);
      expect({ status, problem: result.current.problem }).toEqual({ status, problem: null });
    }
  });

  test("what the server itself said about it stays", async () => {
    refusesA = "Type the price instead.";
    const { result, pick, shows } = sendOne();
    pick("A");
    for (let i = 0; i < STEPS; i++) await next("A");
    shows(1, "check");
    expect(result.current.problem).toBe("Type the price instead.");
  });
});
