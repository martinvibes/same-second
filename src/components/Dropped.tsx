import { useConvexConnectionState } from "convex/react";
import { useLasting } from "../lib/when";

// Calls made meanwhile are held and sent once the connection is back, so this line is all the
// explanation a button that seems stuck needs.
export function Dropped() {
  const { isWebSocketConnected } = useConvexConnectionState();
  const dropped = useLasting(!isWebSocketConnected, 2_000);
  return <output>{dropped && <span className="line">Your connection dropped. Trying again.</span>}</output>;
}
