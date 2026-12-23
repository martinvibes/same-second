// The queued job that has one screenshot read, and what happens when it's done. Convex keeps what
// it schedules for 7 days, so the job never passes on what was read: it saves that itself. Of a
// failure only the reason and the status are logged.
import { vOnCompleteArgs } from "@convex-dev/workpool";
import { v } from "convex/values";
import { imageType } from "../shared/imageType";
import { internal } from "./_generated/api";
import { internalAction, internalMutation } from "./_generated/server";
import { again } from "./again";
import { closeHolds, jobArgs } from "./budget";
import { UNKNOWN_COST_USD } from "./limits";
import { readScreenshot, ReadingFailed } from "./reader";
import { forgetAddress, notAPrice, showReading } from "./show";
import { rawReading } from "./validators";

type Outcome = { kind: "stop" | "over" | "not_price" | "read" };

// The service refused the picture itself, so asking again would be no use.
const REFUSED = [400, 413, 415, 422];

export const read = internalAction({
  args: jobArgs,
  handler: async (ctx, job): Promise<Outcome> => {
    const mine = { ...job, run: crypto.randomUUID() };
    let held = false; // whether there is a cost to settle
    let step: "fetch" | "save" | "other" = "other";
    let costUsd = 0;
    try {
      const claim = await again(() => ctx.runMutation(internal.budget.claim, mine));
      if (claim.kind !== "go") return { kind: claim.kind };
      held = true;
      step = "fetch";
      const file = await ctx.storage.get(claim.storageId);
      if (!file) return { kind: "stop" }; // replaced by a newer picture just now
      const bytes = new Uint8Array(await file.arrayBuffer());
      const type = imageType(bytes);
      if (!type) return { kind: "not_price" };
      step = "other";
      costUsd = UNKNOWN_COST_USD; // from here on it may be charged for
      const reading = await readScreenshot(bytes, type);
      costUsd = reading.costUsd;
      if (!reading.raw.isPriceScreen) return { kind: "not_price" };
      step = "save";
      await again(() => ctx.runMutation(internal.reading.save, { ...job, raw: reading.raw }));
      return { kind: "read" };
    } catch (error) {
      // Only the step: the error's own message can quote the screenshot.
      if (!(error instanceof ReadingFailed)) throw new Error(`reading failed: ${step}`);
      costUsd = error.costUsd;
      if (REFUSED.includes(error.status!)) {
        console.warn(`picture refused: ${error.status}`); // a fault in the setup would show here
        return { kind: "not_price" };
      }
      // The queue logs what's thrown here, and tries once more.
      throw new Error(`reading failed: ${error.reason} ${error.status ?? ""}`);
    } finally {
      // If the cost can't be saved, the $0.02 stays counted, and the reading still counts.
      if (held) {
        await again(() => ctx.runMutation(internal.budget.settleCost, { ...mine, costUsd }))
          .catch(() => console.warn("the AI's cost wasn't saved"));
      }
    }
  },
});

export const save = internalMutation({
  args: { ...jobArgs, raw: rawReading },
  handler: (ctx, { entryId, attempt, raw }) => showReading(ctx, entryId, attempt, raw),
});

/** Runs once for every job, however it ended. */
export const onRead = internalMutation({
  args: vOnCompleteArgs(v.object({ entryId: v.id("entries"), attempt: v.number() })),
  handler: async (ctx, { context: { entryId, attempt }, result }) => {
    const kind = result.kind === "success" ? (result.returnValue as Outcome).kind : "failed";
    // Both tries failed, the job was cancelled, or no money is left for it: the owner types.
    // After a reading was saved the entry is no longer waiting, so this changes nothing.
    if (kind === "failed" || kind === "over") await showReading(ctx, entryId, attempt, null);
    if (kind === "not_price") await notAPrice(ctx, entryId, attempt);
    await closeHolds(ctx, entryId, attempt);
    await forgetAddress(ctx, entryId, attempt);
  },
});
