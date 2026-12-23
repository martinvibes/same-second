import { beforeEach, expect, test, vi } from "vitest";
import { internal } from "../../convex/_generated/api";
import { readScreenshot, ReadingFailed } from "../../convex/reader";
import { initTest } from "./setup";

vi.mock("../../convex/reader", async original => ({ ...await original(), readScreenshot: vi.fn<typeof readScreenshot>() }));
const reader = vi.mocked(readScreenshot);
// The braces matter: a function returned from beforeEach is run as a clean-up.
beforeEach(() => {
  reader.mockReset();
});

async function stored() {
  const t = initTest();
  const storageId = await t.run(ctx => ctx.storage.store(new Blob(["shot"], { type: "image/png" })));
  const left = () => t.run(ctx => ctx.db.system.query("_storage").collect());
  return { t, left, args: { storageId, model: "vendor/m" } };
}

test("reads a stored screenshot and deletes it", async () => {
  reader.mockResolvedValue({ raw: { isPriceScreen: false } as never, costUsd: 0.001 });
  const { t, left, args } = await stored();
  expect(await t.action(internal.readerCheck.read, args))
    .toMatchObject({ raw: { isPriceScreen: false }, costUsd: 0.001, seconds: expect.any(Number) });
  expect(reader).toHaveBeenCalledWith(expect.any(Uint8Array), expect.any(String), "vendor/m");
  expect(await left()).toEqual([]);
});

test("a failed read still reports its cost and deletes the screenshot", async () => {
  reader.mockRejectedValue(new ReadingFailed(0.002, "service", 429));
  const { t, left, args } = await stored();
  expect(await t.action(internal.readerCheck.read, args))
    .toMatchObject({ raw: null, costUsd: 0.002, reason: "service", status: 429 });
  expect(await left()).toEqual([]);
});

test("any other error deletes the screenshot too", async () => {
  reader.mockRejectedValue(new Error("boom"));
  const { t, left, args } = await stored();
  await expect(t.action(internal.readerCheck.read, args)).rejects.toThrow("boom");
  expect(await left()).toEqual([]);
});

test("an upload can be deleted, and deleting it twice is fine", async () => {
  const { t, left, args: { storageId } } = await stored();
  await t.mutation(internal.readerCheck.remove, { storageId });
  await t.mutation(internal.readerCheck.remove, { storageId });
  expect(await left()).toEqual([]);
});
