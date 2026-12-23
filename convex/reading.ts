// A reading arrives (Task 7 calls this) and its owner is asked to confirm it.
import { cleanText } from "../shared/text";
import type { RawReading } from "../shared/types";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import { CONFIRM_MS, HARD_STOP_MS } from "./limits";
import { settleIfDue } from "./settle";

// Others can end up reading it. Cut by whole characters: half of an emoji can't be stored.
const short = (text: string) => Array.from(cleanText(text)).slice(0, 200).join("");
const cut = (text: string | null) => text && short(text);

// Far more than any price screen holds. Without a limit, a wild reading could make the
// round too big to store, and so never revealed.
const clip = (raw: RawReading): RawReading => ({
  isPriceScreen: raw.isPriceScreen, appName: cut(raw.appName),
  offers: raw.offers.slice(0, 20).map(o => ({ option: cut(o.option), priceText: cut(o.priceText) })),
  hotelName: cut(raw.hotelName), checkIn: cut(raw.checkIn), checkOut: cut(raw.checkOut), guests: cut(raw.guests),
  from: cut(raw.from), to: cut(raw.to), taxes: cut(raw.taxes), clock: cut(raw.clock),
  labels: raw.labels.slice(0, 10).map(short),
});

// Does nothing unless this attempt is still waiting to be read. `raw` is null if reading failed.
export async function showReading(
  ctx: MutationCtx, entryId: Id<"entries">, attempt: number, raw: RawReading | null,
): Promise<void> {
  const found = await ctx.db.get("entries", entryId);
  if (!found) return;
  const now = Date.now();
  await settleIfDue(ctx, found.roundId, now);
  const row = (await ctx.db.get("entries", entryId))!;
  if (row.attempt !== attempt || row.status !== "reading") return;
  const { captureEndsAt } = (await ctx.db.get("rounds", row.roundId))!;
  const confirmBy = Math.min(Math.max(now + CONFIRM_MS, captureEndsAt), captureEndsAt + HARD_STOP_MS);
  await ctx.db.patch("entries", entryId,
    { status: "check", raw: raw ? clip(raw) : undefined, readAt: now, confirmBy });
  await ctx.scheduler.runAt(confirmBy, internal.settle.run, { roundId: row.roundId, at: confirmBy });
}
