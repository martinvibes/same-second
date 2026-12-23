// The queued job that has one screenshot read, and what happens when it's done. Convex keeps what
// it schedules for 7 days, so the job never passes on what was read: it saves that itself. Of a
// failure only the reason and the status are logged.
import { vOnCompleteArgs } from "@convex-dev/workpool";
import { v } from "convex/values";
import { imageType } from "../shared/imageType";
import { internal } from "./_generated/api";
import { internalAction, internalMutation } from "./_generated/server";
import { jobArgs } from "./budget";
import { UNKNOWN_COST_USD } from "./limits";
import { readScreenshot, ReadingFailed } from "./reader";
import { clip, forgetAddress, notAPrice, showReading } from "./show";
import { rawReading } from "./validators";

type Outcome = { kind: "stop" | "over" | "not_price" | "read" };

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
      if (!reading.raw.isPriceScreen) return { kind: "not_price" };
      await ctx.runMutation(internal.reading.save, { ...job, raw: clip(reading.raw) });
      return { kind: "read" };
    } catch (error) {
      // Such as the save failing, whose message can quote the screenshot.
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
    await forgetAddress(ctx, entryId, attempt);
  },
});
