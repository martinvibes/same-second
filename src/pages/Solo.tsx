import { useQuery } from "convex/react";
import { useState } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { ReaderDemo } from "../components/ReaderDemo";
import { Unconnected } from "../components/Unconnected";
import { useTitle } from "../lib/arrive";
import { convex } from "../lib/convex";
import { deviceKind } from "../lib/identity";
import { Frame } from "../room/Frame";
import { ON_THEIR_OWN } from "../room/onYourOwn";
import { Ask } from "./NewRound";
import "../room/reveal.css";
import "./solo.css";

const seen = (at: number) => new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "long" });

export function Solo() {
  useTitle("On your own");
  if (!convex) return <Unconnected />;
  return (
    <Frame>
      <main className="solo">
        <Try />
        <ReaderDemo />
      </main>
    </Frame>
  );
}

// One of ours, their own, or their own because they had begun before our list came. Until they choose, the first of ours.
type Picked = Id<"samples"> | "own" | "early" | null;

function Try() {
  const samples = useQuery(api.samples.list, {});
  const [picked, setPicked] = useState<Picked>(null);
  const listed = (picked !== "early" && samples) || []; // under someone's hands nothing moves
  const sampleId = (picked ? listed.find(({ id }) => id === picked) : listed[0])?.id; // one may leave the list meanwhile
  const begin = () => setPicked(now => now ?? sampleId ?? "early");
  const onPhone = deviceKind() === "phone";
  return (
    <Ask first="hotel" sampleId={sampleId} state={ON_THEIR_OWN} onBegin={begin} waits={samples === undefined}>
      <h1>You’re already two shoppers: {onPhone ? "this phone and your laptop" : "this laptop and your phone"}.</h1>
      <p className="lead">
        {onPhone
          ? "Pick what to check. The room gives you a 4-digit code to type on your laptop."
          : "Pick what to check. The room shows a QR code for your phone."}
      </p>
      {listed.length > 0 && (
        <>
          <fieldset className="pick list">
            <legend>Hotels to try</legend>
            {listed.map(({ id, name, city, lastSeenAt }) => (
              <label key={id}>
                <input type="radio" name="sample" checked={id === sampleId} onChange={() => setPicked(id)} />
                <span>{name}, {city}<small>Phone-only price last seen {seen(lastSeenAt)}</small></span>
              </label>
            ))}
            <label>
              <input type="radio" name="sample" checked={!sampleId} onChange={() => setPicked("own")} />
              Something of my own
            </label>
          </fieldset>
          <p className="hint">Rounds you open from this list don’t count in our public numbers.</p>
        </>
      )}
    </Ask>
  );
}
