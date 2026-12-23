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
// At worst a try takes 29 seconds: 20 for the AI, and 3 each for claim, save and settle to wait and
// try again. A picture can arrive 20 seconds after capture closes, so two tries and the pause between
// (under 1) end by 79: just inside the hard stop at 80. One still queued then isn't started.
export const TWICE = { maxAttempts: 2, initialBackoffMs: 500, base: 2 };

export function problemWith({ size, contentType }: { size: number; contentType?: string }) {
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
  // The address can only be asked for here, not inside the job. It goes on the row, not into the
  // job: Convex keeps a scheduled function's arguments for 7 days.
  const address = await addressHash(ctx) ?? undefined;
  await ctx.db.patch("entries", row._id, { status: "reading", raw: undefined, storageId, address });
  const job = { entryId: row._id, attempt: row.attempt };
  await readers.enqueueAction(ctx, internal.reading.read, job,
    { retry: TWICE, onComplete: internal.reading.onRead, context: job });
  return { ok: true as const };
}
