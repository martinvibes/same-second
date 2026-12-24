// A picture that has arrived: refused at once, or stored and queued to be read.
import { Workpool } from "@convex-dev/workpool";
import { imageType } from "../shared/imageType";
import { components, internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import { addressHash } from "./address";
import { MAX_PICTURE_BYTES, rateLimiter, TOO_MANY_PICTURES } from "./limits";
import { askToType, turnAway } from "./show";

export const readers = new Workpool(components.workpool, { maxParallelism: 12 });
// A try waits 29 seconds at most: 20 for the AI, and 3 each for claim, save and settle to try again.
// A picture can arrive 20 seconds after capture closes, so two tries and the pause between (under 1)
// have waited by 79, just inside the hard stop at 80. How long those mutations run and how long storage
// takes to hand the picture over come on top, and nothing bounds them: a second try that ends too late
// changes nothing, and one still queued then isn't started.
export const TWICE = { maxAttempts: 2, initialBackoffMs: 500, base: 2 };

/** The picture, going by its own bytes, or why it won't do. */
export function asPicture(bytes: ArrayBuffer): Blob | { problem: string } {
  if (bytes.byteLength > MAX_PICTURE_BYTES) return { problem: "That picture is too big." };
  const type = imageType(new Uint8Array(bytes));
  return type ? new Blob([bytes], { type }) : { problem: "Send a screenshot as a picture." };
}

/** The picture its owner sent for `attempt`, once every deadline is applied. It's stored in the step that puts it on its row. */
export async function takePicture(ctx: MutationCtx, row: Doc<"entries">, attempt: number, bytes: ArrayBuffer) {
  const entryId = row._id;
  if (attempt === row.attempt && row.status === "out") return { problem: "That arrived too late for this round." };
  // Not wanted: there is a newer picture, or the price is in.
  if (attempt !== row.attempt || row.status !== "sending") return { ok: true as const };
  const picture = asPicture(bytes);
  if ("problem" in picture) {
    await turnAway(ctx, row);
    return picture; // returned, not thrown, so all of this is saved
  }
  // The address can only be asked for here, not inside the job. It goes on the row, not into the
  // job: Convex keeps a scheduled function's arguments for 7 days.
  const address = await addressHash(ctx) ?? undefined;
  if (address && !(await rateLimiter.limit(ctx, "pictureAddress", { key: address })).ok) {
    await askToType(ctx, row);
    return TOO_MANY_PICTURES;
  }
  const storageId = await ctx.storage.store(picture);
  await ctx.db.patch("entries", entryId, { status: "reading", raw: undefined, storageId, address });
  const job = { entryId, attempt };
  await readers.enqueueAction(ctx, internal.reading.read, job,
    { retry: TWICE, onComplete: internal.reading.onRead, context: job });
  return { ok: true as const };
}
