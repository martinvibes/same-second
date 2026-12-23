import type { ReactNode } from "react";
import { Dropped } from "../components/Dropped";
import { Top } from "../components/Top";
import "./room.css";

// White is for reading and typing, black ("hold") for holding still, yellow ("now") for now.
export type Tone = "" | "hold" | "now";

// What surrounds every screen of a room: the bar at the top, in the screen's colours.
export function Frame({ code, tone = "", children }: { code?: string; tone?: Tone; children: ReactNode }) {
  return (
    <div className={`frame ${tone}`}>
      <Dropped />
      <Top code={code} />
      {children}
    </div>
  );
}
