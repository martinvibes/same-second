// A picture that has arrived: refused at once, or stored and queued to be read.
import { Workpool } from "@convex-dev/workpool";
import { imageType } from "../shared/imageType";
import { components, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import { addressHash } from "./address";
import { settleIfDue } from "./settle";
import { turnAway } from "./show";
import { NO_TICKET } from "./tickets";

export const readers = new Workpool(components.workpool, { maxParallelism: 12 });
// A try waits 29 seconds at most: 20 for the AI, and 3 each for claim, save and settle to try again.
// A picture can arrive 20 seconds after capture closes, so two tries and the pause between (under 1)
// have waited by 79, just inside the hard stop at 80. How long those mutations run and how long storage
// takes to hand the picture over come on top, and nothing bounds them: a second try that ends too late
// changes nothing, and one still queued then isn't started.
export const TWICE = { maxAttempts: 2, initialBackoffMs: 500, base: 2 };

/** The picture, going by its own bytes whatever it claims to be, or why it won't do. `bytes` is null if it's too big. */
export function asPicture(bytes: ArrayBuffer | null): Blob | { problem: string } {
  if (!bytes) return { problem: "That picture is too big." };
  const type = imageType(new Uint8Array(bytes));
  return type ? new Blob([bytes], { type }) : { problem: "Send a screenshot as a picture." };
}

/** The picture sent for `attempt`, with every deadline applied. It's stored only if that is still waiting for it. */
export async function takePicture(ctx: MutationCtx, entryId: Id<"entries">, attempt: number, bytes: ArrayBuffer | null) {
  const found = await ctx.db.get("entries", entryId);
  if (!found) return NO_TICKET;
  await settleIfDue(ctx, found.roundId, Date.now());
  const row = (await ctx.db.get("entries", entryId))!;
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
  const storageId = await ctx.storage.store(picture);
  await ctx.db.patch("entries", entryId, { status: "reading", raw: undefined, storageId, address });
  const job = { entryId, attempt };
  await readers.enqueueAction(ctx, internal.reading.read, job,
    { retry: TWICE, onComplete: internal.reading.onRead, context: job });
  return { ok: true as const };
}
