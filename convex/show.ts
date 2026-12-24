// What a reading, or a picture that won't do, does to an entry.
import { cleanText } from "../shared/text";
import type { RawReading } from "../shared/types";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import { CONFIRM_MS, HARD_STOP_MS } from "./limits";
import { settle, settleIfDue } from "./settle";

// Others can end up reading it. Cut by whole characters: half of an emoji can't be stored.
const short = (text: string) => Array.from(cleanText(text)).slice(0, 200).join("");
const cut = (text: string | null) => text && short(text);

// Far more than any price screen holds. Without a limit, a wild reading could make the
// round too big to store, and so never revealed.
export const clip = (raw: RawReading): RawReading => ({
  isPriceScreen: raw.isPriceScreen, appName: cut(raw.appName),
  offers: raw.offers.slice(0, 20).map(o => ({ option: cut(o.option), priceText: cut(o.priceText) })),
  hotelName: cut(raw.hotelName), checkIn: cut(raw.checkIn), checkOut: cut(raw.checkOut), guests: cut(raw.guests),
  from: cut(raw.from), to: cut(raw.to), taxes: cut(raw.taxes), clock: cut(raw.clock),
  labels: raw.labels.slice(0, 10).map(short),
});

// The entry, but only if this attempt is still waiting to be read.
async function stillWaiting(ctx: MutationCtx, entryId: Id<"entries">, attempt: number) {
  const found = await ctx.db.get("entries", entryId);
  if (!found) return null;
  await settleIfDue(ctx, found.roundId, Date.now());
  const row = (await ctx.db.get("entries", entryId))!;
  return row.attempt === attempt && row.status === "reading" ? row : null;
}

async function ask(ctx: MutationCtx, row: Doc<"entries">, raw: RawReading | null): Promise<void> {
  const now = Date.now();
  const { captureEndsAt } = (await ctx.db.get("rounds", row.roundId))!;
  const confirmBy = Math.min(Math.max(now + CONFIRM_MS, captureEndsAt), captureEndsAt + HARD_STOP_MS);
  await ctx.db.patch("entries", row._id,
    { status: "check", raw: raw ? clip(raw) : undefined, aiDown: !raw, readAt: now, confirmBy });
  await ctx.scheduler.runAt(confirmBy, internal.settle.run, { roundId: row.roundId, at: confirmBy });
}

/** Asks the owner to confirm. `raw` is null if nothing could be read, and then they type. */
export async function showReading(
  ctx: MutationCtx, entryId: Id<"entries">, attempt: number, raw: RawReading | null,
): Promise<void> {
  const row = await stillWaiting(ctx, entryId, attempt);
  if (row) await ask(ctx, row, raw);
}

/** Their picture isn't taken, through no fault of theirs, so they get the same time to type. */
export const askToType = (ctx: MutationCtx, row: Doc<"entries">) => ask(ctx, row, null);

/** The picture won't do. They can send another while capture is open; after that they're out. */
export async function turnAway(ctx: MutationCtx, row: Doc<"entries">): Promise<void> {
  const now = Date.now();
  const { captureEndsAt } = (await ctx.db.get("rounds", row.roundId))!;
  if (now < captureEndsAt) return ctx.db.patch("entries", row._id, { status: "retake" });
  await ctx.db.patch("entries", row._id, { status: "out", why: "unreadable" });
  await settle(ctx, row.roundId, now);
}

export async function notAPrice(ctx: MutationCtx, entryId: Id<"entries">, attempt: number): Promise<void> {
  const row = await stillWaiting(ctx, entryId, attempt);
  if (row) await turnAway(ctx, row);
}

/** The reading is over, however it ended. A newer attempt has its own address, which stays. */
export async function forgetAddress(ctx: MutationCtx, entryId: Id<"entries">, attempt: number): Promise<void> {
  const row = await ctx.db.get("entries", entryId);
  if (row?.attempt === attempt) await ctx.db.patch("entries", entryId, { address: undefined });
}
