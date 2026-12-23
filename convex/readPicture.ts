// One try at one picture, for a round (reading.ts) or without a room (demoReading.ts): pay, fetch,
// ask the AI, save, settle. What was read goes to `save` and nowhere else, and of a failure only
// the reason and the status are logged.
import { imageType } from "../shared/imageType";
import type { RawReading } from "../shared/types";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import type { ActionCtx } from "./_generated/server";
import { again } from "./again";
import { UNKNOWN_COST_USD } from "./limits";
import { readScreenshot, ReadingFailed } from "./reader";

export type Outcome = { kind: "stop" | "over" | "refused" | "not_price" | "read" };
type Claim = { kind: "go"; storageId: Id<"_storage"> } | { kind: "stop" | "over" };
type Steps = { claim: (run: string) => Promise<Claim>; save: (raw: RawReading) => Promise<unknown> };

// The service refused the picture itself, so asking again would be no use. That says nothing about
// what it shows, so its owner types.
const REFUSED = [400, 413, 415, 422];

/** `claim` and `save` may be asked twice, and must change nothing the second time. */
export async function readPicture(ctx: ActionCtx, job: string, { claim, save }: Steps): Promise<Outcome> {
  const run = crypto.randomUUID();
  let held = false; // whether there is a cost to settle
  let step: "fetch" | "save" | "other" = "other";
  let costUsd = 0;
  try {
    const claimed = await again(() => claim(run));
    if (claimed.kind !== "go") return { kind: claimed.kind };
    held = true;
    step = "fetch";
    const file = await ctx.storage.get(claimed.storageId);
    if (!file) return { kind: "stop" }; // replaced by a newer picture just now
    const bytes = new Uint8Array(await file.arrayBuffer());
    const type = imageType(bytes);
    if (!type) return { kind: "not_price" };
    step = "other";
    costUsd = UNKNOWN_COST_USD; // from here on it may be charged for
    const { raw, costUsd: cost } = await readScreenshot(bytes, type);
    costUsd = cost;
    if (!raw.isPriceScreen) return { kind: "not_price" };
    step = "save";
    await again(() => save(raw));
    return { kind: "read" };
  } catch (error) {
    // Only the step: the error's own message can quote the screenshot.
    if (!(error instanceof ReadingFailed)) throw new Error(`reading failed: ${step}`);
    costUsd = error.costUsd;
    if (REFUSED.includes(error.status!)) {
      console.warn(`picture refused: ${error.status}`); // a fault in the setup would show here
      return { kind: "refused" };
    }
    // The queue logs what's thrown here, and tries once more.
    throw new Error(`reading failed: ${error.reason} ${error.status ?? ""}`);
  } finally {
    // If the cost can't be saved, the $0.02 stays counted, and the reading still counts.
    if (held) {
      await again(() => ctx.runMutation(internal.budget.settleCost, { job, run, costUsd }))
        .catch(() => console.warn("the AI's cost wasn't saved"));
    }
  }
}

/** Whether the queue's last error was about this one picture: too slow, or a reply that was no use. */
export const isOneOff = (error: string) => /reading failed: (timeout|bad_reply)/.test(error);
