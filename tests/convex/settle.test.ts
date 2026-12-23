import { expect, test } from "vitest";
import { overdue } from "../../convex/settle";

const END = 1_000_000;

test.each([
  ["no entry", null, END, "missing"],
  ["retake", { status: "retake" as const }, END, "unreadable"],
  ["sending", { status: "sending" as const }, END + 20_000, "late"],
  ["reading", { status: "reading" as const }, END + 80_000, "unreadable"],
  ["check", { status: "check" as const, confirmBy: END + 30_000 }, END + 30_000, "unconfirmed"],
])("%s is overdue exactly at its deadline and not before", (_, entry, deadline, why) => {
  expect(overdue(entry, END, deadline - 1)).toBeNull();
  expect(overdue(entry, END, deadline)).toBe(why);
});

test("nothing keeps an entry open past the hard stop", () => {
  expect(overdue({ status: "check", confirmBy: END + 500_000 }, END, END + 80_000)).toBe("unconfirmed");
  expect(overdue({ status: "check" }, END, END + 80_000)).toBe("unconfirmed");
});

test.each(["locked", "out"] as const)("%s is never overdue", status => {
  expect(overdue({ status }, END, END * 9)).toBeNull();
});
