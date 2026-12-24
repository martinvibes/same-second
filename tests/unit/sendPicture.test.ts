// What a call that fails does. That the newest picture wins is tested in tests/ui/send.test.tsx.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { sendPicture } from "../../src/lib/sendPicture";

vi.mock("../../src/lib/convex", () => ({ convex: { url: "https://test.invalid" } }));

// As Convex words it once its own tries have run out. Nothing was saved then.
const conflict = () => Response.json({ code: "OptimisticConcurrencyControlFailure", message: "Data changed." }, { status: 503 });
const taken = () => Response.json({ status: "success", value: { ok: true } });
const calls = vi.fn<typeof fetch>();
const args = { entryId: "entry1" as Id<"entries">, attempt: 1, playerKey: "key", bytes: new ArrayBuffer(1) };
const send = (stop?: AbortController) => sendPicture(api.capture.send, args, stop);

/** What it fails with, once it no longer tries. */
async function endOf(sent: Promise<unknown>): Promise<string> {
  const end = sent.then(() => "sent", (error: Error) => error.message);
  await vi.advanceTimersByTimeAsync(5_000);
  return end;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", calls.mockReset());
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("a picture that lost to other pictures is sent again, up to twice, a moment later", async () => {
  calls.mockImplementationOnce(async () => conflict()).mockImplementationOnce(async () => conflict()).mockImplementation(async () => taken());
  const sent = send();
  await vi.advanceTimersByTimeAsync(199);
  expect(calls).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(2_000);
  await expect(sent).resolves.toEqual({ ok: true });
  expect(calls).toHaveBeenCalledTimes(3);
});

test("after the third conflict it gives up", async () => {
  calls.mockImplementation(async () => conflict());
  await expect(endOf(send())).resolves.toContain("OptimisticConcurrencyControlFailure");
  expect(calls).toHaveBeenCalledTimes(3);
});

// The server may have it, with only the answer lost. For a demo a second one would then be refused.
test.each<[string, string, () => Promise<Response>]>([
  ["the network fails", "offline", async () => { throw new TypeError("offline"); }],
  ["the server fails in another way", "InternalServerError", async () => Response.json({ code: "InternalServerError" }, { status: 500 })],
])("it isn't sent again when %s", async (_, says, answer) => {
  calls.mockImplementation(answer);
  await expect(endOf(send())).resolves.toContain(says);
  expect(calls).toHaveBeenCalledTimes(1);
});

test("it isn't sent again once a newer picture has stopped it", async () => {
  calls.mockImplementation(async (_, options) => {
    options!.signal!.throwIfAborted();
    return conflict();
  });
  const stop = new AbortController();
  setTimeout(() => stop.abort(), 100);
  await expect(endOf(send(stop))).resolves.toContain("aborted");
  expect(calls.mock.settledResults.filter(({ type }) => type === "fulfilled")).toHaveLength(1);
});
