import { describe, expect, test } from "vitest";
import { stepOf, typeBy } from "../../src/room/step";

const GO = 1_000_000;
const END = GO + 90_000;
type Round = NonNullable<Parameters<typeof stepOf>[0]>;
type Status = NonNullable<Round["mine"]>["status"];

const round = (status: Status | null, change: Partial<Round> = {}): Round =>
  ({ state: "running", playing: true, goAt: GO, captureEndsAt: END, mine: status && { status, confirmBy: null }, ...change });

test("no round yet is the lobby", () => {
  expect(stepOf(null, GO)).toBe("lobby");
});

test.each([0, GO - 1, GO, END, END + 100_000])("a revealed round is the reveal at %i, for everyone who was in it", now => {
  expect(stepOf(round("locked", { state: "revealed" }), now)).toBe("reveal");
  expect(stepOf(round("out", { state: "revealed" }), now)).toBe("reveal");
});

test.each([GO - 1, GO, END])("someone who wasn't in the round never sees its result, whenever they joined (%i)", now => {
  expect(stepOf(round(null, { playing: false }), now)).toBe("watching");
  expect(stepOf(round(null, { playing: false, state: "revealed" }), now)).toBe("watching");
});

test("someone who takes over without having played gets the lobby, where Start is, and not before the round is over", () => {
  const over = round(null, { playing: false, state: "revealed" });
  expect(stepOf(over, END, false, true)).toBe("lobby");
  expect(stepOf(round(null, { playing: false }), GO, false, true)).toBe("watching");
  expect(stepOf(round("locked", { state: "revealed" }), END, false, true)).toBe("reveal");
});

describe("the moment of GO", () => {
  test("one millisecond before is still the countdown, whatever else is known", () => {
    for (const status of [null, "sending", "reading", "check", "retake", "locked", "out"] as const) {
      expect(stepOf(round(status), GO - 1, true)).toBe("countdown");
    }
  });
  test("at GO itself it's time to send", () => {
    expect(stepOf(round(null), GO)).toBe("capture");
  });
});

test.each([["locked", "waiting"], ["out", "waiting"], ["check", "check"], ["reading", "reading"]] as const)(
  "%s is %s, before and after the 90 seconds", (status, step) => {
    for (const now of [GO, END - 1, END, END + 50_000]) {
      expect(stepOf(round(status), now)).toBe(step);
      expect(stepOf(round(status), now, true)).toBe(step);
    }
  });

test("a picture on its way from this tab is being read, even after the 90 seconds", () => {
  for (const now of [GO, END - 1, END, END + 10_000]) expect(stepOf(round("sending"), now, true)).toBe("reading");
});

describe("the end of the 90 seconds", () => {
  // `sending` with no picture under way here is what a reload leaves.
  test.each([null, "retake", "sending"] as const)("with %s, sending is possible until the last millisecond", status => {
    expect(stepOf(round(status), END - 1)).toBe("capture");
    expect(stepOf(round(status), END)).toBe("waiting");
  });
});

describe("until when a price can be typed", () => {
  const by = (status: Status | null, sendingHere = false, over = false) => typeBy(round(status), sendingHere, over);

  test("until the end of the 90 seconds, or 20 more while a picture is on its way", () => {
    expect(by(null)).toBe(END);
    expect(by("retake")).toBe(END);
    expect(by("sending")).toBe(END);
    expect(by("sending", true)).toBe(END + 20_000);
  });
  test("while a picture is being read, the 90 seconds aren't the end, so nothing is said until they're over", () => {
    expect(by("reading")).toBeNull();
    expect(by("reading", false, true)).toBe(END + 80_000); // when the server puts out everything still open
  });
});
