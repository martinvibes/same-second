import type { ReactNode } from "react";
import { Dropped } from "../components/Dropped";
import { Top } from "../components/Top";
import "./room.css";

// What surrounds every screen of a room. The bar at the top is white where the screen is black.
export function Frame({ code, black = false, children }: { code?: string; black?: boolean; children: ReactNode }) {
  return (
    <div className={black ? "frame black" : "frame"}>
      <Dropped />
      <Top code={code} />
      {children}
    </div>
  );
}
