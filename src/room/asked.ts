import { mentions, writeDate } from "../../shared/screenText";
import type { Target } from "../../shared/types";

/** What the room looks up, in one line: "Uber Comfort from A to B". */
export function askedFor(target: Target): string {
  const { option, appName } = target;
  if (target.kind === "ride") {
    // "UberX" already says which app it is.
    const ride = mentions(option, appName) ? option : `${appName} ${option}`;
    return `${ride} from ${target.pickup} to ${target.dropoff}`;
  }
  const { hotelName, checkIn, checkOut, guests } = target;
  const stay = `${writeDate(checkIn)} to ${writeDate(checkOut)}`;
  return `${option} at ${hotelName}, ${stay}, ${guests} ${guests === 1 ? "guest" : "guests"}`;
}
