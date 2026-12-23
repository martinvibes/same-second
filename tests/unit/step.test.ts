import { describe, expect, test } from "vitest";
import { stepOf } from "../../src/room/step";

const GO = 1_000_000;
const END = GO + 90_000;
type Round = NonNullable<Parameters<typeof stepOf>[0]>;
type Status = NonNullable<Round["mine"]>["status"];

const round = (status: Status | null, change: Partial<Round> = {}): Round =>
  ({ state: "running", playing: true, goAt: GO, captureEndsAt: END, mine: status && { status, confirmBy: null }, ...change });

test("no round yet is the lobby", () => {
  expect(stepOf(null, GO)).toBe("lobby");
});

test.each([0, GO - 1, GO, END, END + 100_000])("a revealed round is the reveal at %i, for everyone", now => {
  expect(stepOf(round("locked", { state: "revealed" }), now)).toBe("reveal");
  expect(stepOf(round("out", { state: "revealed" }), now)).toBe("reveal");
  expect(stepOf(round(null, { state: "revealed", playing: false }), now)).toBe("reveal");
});

test.each([GO - 1, GO, END])("someone who joined during the round watches at %i", now => {
  expect(stepOf(round(null, { playing: false }), now)).toBe("watching");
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
