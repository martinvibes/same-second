import { act, renderHook } from "@testing-library/react";
import { expect, test } from "vitest";
import { useAct } from "../../src/lib/act";

test("a refusal from the server is shown with proper apostrophes", async () => {
  const { result } = renderHook(() => useAct());
  await act(async () => void await result.current.act(async () => ({ problem: "That's too long." })));
  expect(result.current.problem).toBe("That’s too long.");
});
