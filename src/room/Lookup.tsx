import { hotelUrl, isBookingLink } from "../../shared/links";
import type { Target } from "../../shared/types";

/** How to get to the price: the hotel's page, or what to do in the app. */
export function Lookup({ target }: { target: Target }) {
  if (target.kind === "ride") return <p>Open {target.appName}, enter this route and stop at the price.</p>;
  // A link to a site we don't know says where it goes before anyone follows it.
  const where = isBookingLink(target.url) ? "" : ` on ${new URL(target.url).hostname}`;
  return (
    <a className="link" href={hotelUrl(target)} target="_blank" rel="noopener noreferrer">
      Open the hotel page{where}
    </a>
  );
}
