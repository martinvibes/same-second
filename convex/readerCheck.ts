// For scripts/reader-accuracy.ts only: nothing here is public.
import { v } from "convex/values";
import { internalAction, internalMutation } from "./_generated/server";
import { readScreenshot, ReadingFailed } from "./reader";

export const uploadUrl = internalMutation({
  args: {},
  handler: ctx => ctx.storage.generateUploadUrl(),
});

/** Reads one uploaded screenshot with the given model. The screenshot is deleted whatever happens. */
export const read = internalAction({
  args: { storageId: v.id("_storage"), model: v.string() },
  handler: async (ctx, { storageId, model }) => {
    const started = Date.now();
    const seconds = () => (Date.now() - started) / 1000;
    try {
      const image = await ctx.storage.get(storageId);
      if (!image) throw new Error("No such screenshot.");
      const reading = await readScreenshot(new Uint8Array(await image.arrayBuffer()), image.type, model);
      return { ...reading, seconds: seconds() };
    } catch (error) {
      if (!(error instanceof ReadingFailed)) throw error;
      return { raw: null, costUsd: error.costUsd, seconds: seconds() };
    } finally {
      await ctx.storage.delete(storageId);
    }
  },
});
