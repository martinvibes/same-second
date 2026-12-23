// The queued job that has one screenshot read, and what happens when it's done. Convex keeps what
// it schedules for 7 days, so the job never passes on what was read: it saves that itself.
import { vOnCompleteArgs } from "@convex-dev/workpool";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction, internalMutation } from "./_generated/server";
import { closeHolds, jobArgs, jobName } from "./budget";
import { readPicture, type Outcome } from "./readPicture";
import { forgetAddress, notAPrice, showReading } from "./show";
import { rawReading } from "./validators";

export const read = internalAction({
  args: jobArgs,
  handler: (ctx, job): Promise<Outcome> => readPicture(ctx, jobName(job), {
    claim: run => ctx.runMutation(internal.budget.claim, { ...job, run }),
    save: raw => ctx.runMutation(internal.reading.save, { ...job, raw }),
  }),
});

export const save = internalMutation({
  args: { ...jobArgs, raw: rawReading },
  handler: (ctx, { entryId, attempt, raw }) => showReading(ctx, entryId, attempt, raw),
});

/** Runs once for every job, however it ended. */
export const onRead = internalMutation({
  args: vOnCompleteArgs(v.object(jobArgs)),
  handler: async (ctx, { context, result }) => {
    const { entryId, attempt } = context;
    const kind = result.kind === "success" ? (result.returnValue as Outcome).kind : "failed";
    // Both tries failed, the job was cancelled, the picture was refused or no money is left for it:
    // the owner types.
    // After a reading was saved the entry is no longer waiting, so this changes nothing.
    if (kind === "failed" || kind === "over" || kind === "refused") await showReading(ctx, entryId, attempt, null);
    if (kind === "not_price") await notAPrice(ctx, entryId, attempt);
    await closeHolds(ctx, jobName(context));
    await forgetAddress(ctx, entryId, attempt);
  },
});
