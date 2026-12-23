// A picture that has arrived: refused at once, or queued to be read.
import { Workpool } from "@convex-dev/workpool";
import { IMAGE_TYPES } from "../shared/imageType";
import { components, internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import { addressHash } from "./address";
import { MAX_PICTURE_BYTES } from "./limits";
import { turnAway } from "./show";

export const readers = new Workpool(components.workpool, { maxParallelism: 12 });
// Two tries of at most 20 seconds each, so about 41 seconds: inside the hard stop.
const TWICE = { maxAttempts: 2, initialBackoffMs: 500, base: 2 };

function problemWith({ size, contentType }: { size: number; contentType?: string }) {
  if (size > MAX_PICTURE_BYTES) return "That picture is too big.";
  return IMAGE_TYPES.includes(contentType ?? "") ? null : "Send a screenshot as a picture.";
}

/** `row` is waiting for this very picture. */
export async function takePicture(ctx: MutationCtx, row: Doc<"entries">, storageId: Id<"_storage">) {
  const problem = problemWith((await ctx.db.system.get("_storage", storageId))!);
  if (problem) {
    await ctx.storage.delete(storageId);
    await turnAway(ctx, row);
    return { problem }; // returned, not thrown, so all of this is saved
  }
  await ctx.db.patch("entries", row._id, { status: "reading", storageId });
  const job = { entryId: row._id, attempt: row.attempt };
  // Queued in this transaction. The address can only be asked for here, not inside the job.
  await readers.enqueueAction(ctx, internal.reading.read, { ...job, address: await addressHash(ctx) },
    { retry: TWICE, onComplete: internal.reading.onRead, context: job });
  return { ok: true as const };
}
