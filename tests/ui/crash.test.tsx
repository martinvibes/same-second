import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { Crash } from "../../src/components/Crash";
import { reportError } from "../../src/lib/sentry";

vi.mock("../../src/lib/sentry", () => ({ reportError: vi.fn<() => void>() }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function Broken(): never {
  throw new Error("made up");
}

test("a screen that crashes says so plainly, is reported, and offers a reload", () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const reload = vi.fn<() => void>();
  vi.stubGlobal("location", { reload });
  render(<Crash><Broken /></Crash>);

  screen.getByRole("heading", { level: 1, name: "This screen stopped working." });
  expect(document.activeElement).toBe(screen.getByRole("heading"));
  expect(reportError).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole("button", { name: "Reload" }));
  expect(reload).toHaveBeenCalled();
});

test("a screen that works is left alone", () => {
  render(<Crash><p>Fine</p></Crash>);
  screen.getByText("Fine");
  expect(screen.queryByRole("button")).toBeNull();
});
