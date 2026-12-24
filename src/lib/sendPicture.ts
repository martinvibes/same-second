// A picture goes to its mutation in a call of its own. Over the live connection it would hold up everything
// else a slow phone has to say and hear.
import { ConvexHttpClient } from "convex/browser";
import type { FunctionReturnType } from "convex/server";
import type { api } from "../../convex/_generated/api";
import { convex } from "./convex";

type TakesPicture = typeof api.capture.send | typeof api.demo.send;

const LONGEST_MS = 110_000; // as long as a round waits for one: 90 seconds, and 20 more
const TRIES = 3;

// Many pictures at the same instant, and Convex ran out of its own tries for this one. It saved nothing, so
// sending again is safe. After any other failure the server may have the picture.
const lostToOthers = (error: unknown) => error instanceof Error && error.message.includes("OptimisticConcurrencyControlFailure");

/** Gives up after a while, or as soon as `stop` says so. */
export async function sendPicture<To extends TakesPicture>(
  to: To, args: To["_args"], stop = new AbortController(),
): Promise<FunctionReturnType<To>> {
  const client = new ConvexHttpClient(convex!.url, {
    logger: false, fetch: (url, options) => fetch(url, { ...options, signal: stop.signal }),
  });
  const timer = setTimeout(() => stop.abort(), LONGEST_MS);
  try {
    for (let tried = 1; ; tried++) {
      try {
        return await client.mutation<TakesPicture>(to, args, { skipQueue: true });
      } catch (error) {
        if (tried === TRIES || !lostToOthers(error)) throw error;
        await new Promise(done => setTimeout(done, 200 + Math.random() * 800));
      }
    }
  } finally {
    clearTimeout(timer);
  }
}
