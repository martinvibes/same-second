import { useConvexConnectionState } from "convex/react";
import { useSyncExternalStore } from "react";
import { useLasting } from "../lib/when";

function listen(changed: () => void) {
  const events = ["online", "offline"];
  for (const event of events) addEventListener(event, changed);
  return () => {
    for (const event of events) removeEventListener(event, changed);
  };
}

/** The browser knows at once that there's no network. The connection itself can take half a minute to notice. */
const useOffline = () => useSyncExternalStore(listen, () => !navigator.onLine);

// Calls made meanwhile are held and sent once the connection is back, so this line is all the
// explanation a button that seems stuck needs.
export function Dropped() {
  const { isWebSocketConnected } = useConvexConnectionState();
  const offline = useOffline();
  const dropped = useLasting(!isWebSocketConnected, 2_000);
  return <output>{(offline || dropped) && <span className="line">Your connection dropped. Trying again.</span>}</output>;
}
