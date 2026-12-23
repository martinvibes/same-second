import type { ReactNode } from "react";
import { Phones } from "../components/Phones";

type Props = { name: string; note?: string; ready: boolean; children?: ReactNode };

// Everyone is drawn as a phone: solid once they're ready, an outline until then. The words say it too.
export function Person({ name, note, ready, children }: Props) {
  return (
    <li>
      {ready ? <Phones states={["down"]} /> : <Outline />}
      {name}
      {note && <small>{note}</small>}
      {children}
    </li>
  );
}

const Outline = () => (
  <svg className="outline" viewBox="0 0 44 88" aria-hidden="true">
    <rect x="2" y="2" width="40" height="84" rx="10" />
  </svg>
);
