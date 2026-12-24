// A picture goes to its mutation in a call of its own. Over the live connection it would hold up everything
// else a slow phone has to say and hear.
import { ConvexHttpClient } from "convex/browser";
import type { FunctionReturnType } from "convex/server";
import type { api } from "../../convex/_generated/api";
import { convex } from "./convex";

type TakesPicture = typeof api.capture.send | typeof api.demo.send;

const LONGEST_MS = 110_000; // as long as a round waits for one: 90 seconds, and 20 more

/** Gives up after a while, or as soon as `stop` says so. */
export async function sendPicture<To extends TakesPicture>(
  to: To, args: To["_args"], stop = new AbortController(),
): Promise<FunctionReturnType<To>> {
  const client = new ConvexHttpClient(convex!.url, {
    logger: false, fetch: (url, options) => fetch(url, { ...options, signal: stop.signal }),
  });
  const timer = setTimeout(() => stop.abort(), LONGEST_MS);
  try {
    return await client.mutation<TakesPicture>(to, args, { skipQueue: true });
  } finally {
    clearTimeout(timer);
  }
}
