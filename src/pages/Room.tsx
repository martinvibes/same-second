import { useQuery } from "convex/react";
import { useState } from "react";
import { useParams } from "wouter";
import { api } from "../../convex/_generated/api";
import { Unconnected } from "../components/Unconnected";
import { useTitle } from "../lib/arrive";
import { convex } from "../lib/convex";
import { getPlayerKey } from "../lib/identity";
import { Connecting } from "../room/Connecting";
import { Frame } from "../room/Frame";
import { Join, NoSuchRoom } from "../room/Join";

export function Room() {
  const { code = "" } = useParams();
  useTitle(`Room ${code}`);
  if (!convex) return <Unconnected />;
  if (!/^\d{4}$/.test(code)) return <Frame><NoSuchRoom /></Frame>;
  return <Inside key={code} code={code} />;
}

function Inside({ code }: { code: string }) {
  const [seat] = useState(() => ({ code, playerKey: getPlayerKey() }));
  const view = useQuery(api.rooms.view, seat);
  if (view) return <Frame code={code}><div className="scene"><main className="scene-body"><h1>You’re in.</h1></main></div></Frame>;
  return <Frame code={code}>{view === null ? <Join seat={seat} /> : <Connecting />}</Frame>;
}
