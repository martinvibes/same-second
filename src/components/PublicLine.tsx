import type { FunctionReturnType } from "convex/server";
import type { api } from "../../convex/_generated/api";
import { writeDate } from "../../shared/screenText";

export type PublicRound = FunctionReturnType<typeof api.publish.latest>[number];

/** Percentages have one decimal, and a gap too small for that is still a gap. */
export const percent = (gapPct: number) => (gapPct > 0 && gapPct < 0.1 ? "under 0.1%" : `${gapPct}%`);

const WHERE = {
  ride: { uber: "Uber ride", bolt: "Bolt ride", booking: "Booking.com ride", other: "Ride on another app" },
  hotel: { uber: "Uber room", bolt: "Bolt room", booking: "Booking.com room", other: "Room on another site" },
};

function apart(gapPct: number) {
  if (gapPct === 0) return "Same price";
  const words = `${percent(gapPct)} apart`;
  return words[0]!.toUpperCase() + words.slice(1);
}

/** One public round. The people in it are shown this same line before they agree to it. */
export function PublicLine({ round }: { round: PublicRound }) {
  const { app, kind, currency, prices, gapPct, date } = round;
  return (
    <>
      <b>{apart(gapPct)}</b>
      <span>{WHERE[kind][app]}, {prices} prices in {currency}</span>
      <time dateTime={date}>{writeDate(date)}</time>
    </>
  );
}
