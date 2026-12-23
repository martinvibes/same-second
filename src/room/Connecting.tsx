import { useLasting } from "../lib/when";

// Usually over before anyone could read it, so at first there's nothing to flash past.
export function Connecting() {
  const slow = useLasting(true, 400);
  return (
    <div className="scene">
      <main className="scene-body">
        <output className="asked">{slow && "Connecting."}</output>
      </main>
    </div>
  );
}
