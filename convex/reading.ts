// The queued job that has one screenshot read, and what happens when it's done. Nothing the AI
// said about a failure is logged or kept, only the reason and the status.
import { vOnCompleteArgs } from "@convex-dev/workpool";
import { v } from "convex/values";
import { imageType } from "../shared/imageType";
import type { RawReading } from "../shared/types";
import { internal } from "./_generated/api";
import { internalAction, internalMutation } from "./_generated/server";
import { jobArgs } from "./budget";
import { UNKNOWN_COST_USD } from "./limits";
import { readScreenshot, ReadingFailed } from "./reader";
import { clip, notAPrice, showReading } from "./show";

type Outcome = { kind: "stop" | "over" | "not_price" } | { kind: "read"; raw: RawReading };

export const read = internalAction({
  args: jobArgs,
  handler: async (ctx, job): Promise<Outcome> => {
    const claim = await ctx.runMutation(internal.budget.claim, job);
    if (claim.kind !== "go") return { kind: claim.kind };
    let costUsd = 0;
    try {
      const file = await ctx.storage.get(claim.storageId);
      if (!file) return { kind: "stop" }; // replaced by a newer picture just now
      const bytes = new Uint8Array(await file.arrayBuffer());
      const type = imageType(bytes);
      if (!type) return { kind: "not_price" };
      costUsd = UNKNOWN_COST_USD; // from here on it may be charged for
      const reading = await readScreenshot(bytes, type);
      costUsd = reading.costUsd;
      return reading.raw.isPriceScreen ? { kind: "read", raw: clip(reading.raw) } : { kind: "not_price" };
    } catch (error) {
      if (!(error instanceof ReadingFailed)) throw new Error("reading failed");
      costUsd = error.costUsd;
      // The queue logs what's thrown here, and tries once more.
      throw new Error(`reading failed: ${error.reason} ${error.status ?? ""}`);
    } finally {
      // If the cost can't be saved, the $0.02 stays counted, and the reading still counts.
      await ctx.runMutation(internal.budget.settleCost, { day: claim.day, costUsd }).catch(() => {});
    }
  },
});

/** Runs once for every job, however it ended. */
export const onRead = internalMutation({
  args: vOnCompleteArgs(v.object({ entryId: v.id("entries"), attempt: v.number() })),
  handler: async (ctx, { context: { entryId, attempt }, result }) => {
    // Both tries failed, or the job was cancelled: the owner types.
    if (result.kind !== "success") return showReading(ctx, entryId, attempt, null);
    const outcome = result.returnValue as Outcome;
    if (outcome.kind === "read") await showReading(ctx, entryId, attempt, outcome.raw);
    if (outcome.kind === "over") await showReading(ctx, entryId, attempt, null);
    if (outcome.kind === "not_price") await notAPrice(ctx, entryId, attempt);
  },
});
