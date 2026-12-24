import { useState } from "react";
import { useParams } from "wouter";
import { Unconnected } from "../components/Unconnected";
import { useTitle } from "../lib/arrive";
import { convex } from "../lib/convex";
import { getPlayerKey } from "../lib/identity";
import { Connecting } from "../room/Connecting";
import { Frame } from "../room/Frame";
import { Join, NoSuchRoom } from "../room/Join";
import type { View } from "../room/Reveal";
import { Round } from "../room/Round";
import type { Seat } from "../room/seat";
import { usePresence } from "../room/usePresence";
import { useView } from "../room/useView";

export function Room() {
  const { code = "" } = useParams();
  const possible = /^\d{4}$/.test(code);
  useTitle(convex && possible ? null : `Room ${code}`);
  if (!convex) return <Unconnected />;
  if (!possible) return <Frame><NoSuchRoom /></Frame>;
  return <Inside key={code} code={code} />;
}

function Inside({ code }: { code: string }) {
  const [seat] = useState(() => ({ code, playerKey: getPlayerKey() }));
  const view = useView(seat);
  const [wasIn, setWasIn] = useState(false);
  if (view && !wasIn) setWasIn(true);
  useTitle(view ? null : `Room ${code}`); // inside, it follows the round
  if (view) return <Present view={view} seat={seat} />;
  return <Frame code={code}>{view === null ? <Join seat={seat} wasIn={wasIn} /> : <Connecting />}</Frame>;
}

function Present({ view, seat }: { view: View; seat: Seat }) {
  usePresence(seat);
  return <Round key={view.round?.number ?? 0} view={view} seat={seat} />;
}
