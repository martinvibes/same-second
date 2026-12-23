import { useMutation, useQuery } from "convex/react";
import { type ChangeEvent, useRef, useState } from "react";
import { Link } from "wouter";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { MODEL_COMPANY } from "../../shared/readerModel";
import type { RawReading } from "../../shared/types";
import { useAct } from "../lib/act";
import { curly } from "../lib/curly";
import { getPlayerKey } from "../lib/identity";
import { ImageProblem, shrinkImage } from "../lib/image";
import { useLasting } from "../lib/when";
import { Problem } from "./Problem";

const UPLOAD_MS = 60_000;
const READING_MS = 120_000; // then nobody waits any longer

// The screenshot reader without a room: send one, see what it copied.
export function ReaderDemo() {
  const picker = useRef<HTMLInputElement>(null);
  const [demoId, setDemoId] = useState<Id<"demos"> | null>(null);
  const begin = useMutation(api.demo.begin);
  const { act, busy, problem } = useAct();
  const playerKey = getPlayerKey();
  const demo = useQuery(api.demo.mine, demoId ? { demoId, playerKey } : "skip");
  const waiting = demoId !== null && (demo === undefined || demo?.status === "sending" || demo?.status === "reading");
  const status = useLasting(waiting, READING_MS) ? "down" : demo?.status;
  const reading = busy || (waiting && status !== "down");

  async function send(file: File) {
    setDemoId(null);
    const sent = await act(async () => {
      const picture = await shrinkImage(file).catch((error: unknown) => {
        if (error instanceof ImageProblem) return { problem: error.message };
        throw error;
      });
      if ("problem" in picture) return picture;
      const begun = await begin({ playerKey });
      if ("problem" in begun) return begun;
      const upload = await fetch(begun.uploadUrl, {
        method: "POST", headers: { "Content-Type": picture.type }, body: picture, signal: AbortSignal.timeout(UPLOAD_MS),
      });
      const answer: { ok?: true; problem?: string } = await upload.json();
      if (answer.problem) return { problem: answer.problem };
      if (!answer.ok) throw new Error("upload failed");
      return begun;
    });
    if (sent) setDemoId(sent.demoId);
  }

  function choose({ currentTarget }: ChangeEvent<HTMLInputElement>) {
    const file = currentTarget.files?.[0];
    if (file) void send(file);
    currentTarget.value = ""; // so the same one can be chosen again
  }

  return (
    <section className="reader">
      <h2>Try the screenshot reader</h2>
      <p>
        {MODEL_COMPANY}’s AI copies what’s on your screenshot, and only you see the result. The picture is deleted as
        soon as it’s read, and the text within an hour.
      </p>
      <Problem>{problem && curly(problem)}</Problem>
      <input ref={picker} type="file" accept="image/*" hidden onChange={choose} />
      <button type="button" className="button second" aria-busy={reading}
        onClick={() => { if (!reading) picker.current?.click(); }}>
        {!reading && demo ? "Try another screenshot" : "Choose a screenshot"}
      </button>
      <div aria-live="polite">
        {reading && <p>Reading your screenshot.</p>}
        {status === "not_price" && <p>That doesn’t look like a price screen.</p>}
        {status === "unread" && <p>We couldn’t read that one. Try again.</p>}
        {status === "down" && (
          <p>
            The AI isn’t available right now. In a round you can type the price instead.{" "}
            <Link href="/new">Start a round</Link>
          </p>
        )}
        {demo?.raw && <Copied raw={demo.raw} />}
      </div>
    </section>
  );
}

// As it was written on the screen: nothing here is worked out or tidied up.
function Copied({ raw }: { raw: RawReading }) {
  const rows: [string, string | null][] = [
    ["App", raw.appName],
    ...raw.offers.map(({ option, priceText }): [string, string | null] => [option ?? "No name", priceText]),
    ["Hotel", raw.hotelName], ["Check-in", raw.checkIn], ["Check-out", raw.checkOut], ["Guests", raw.guests],
    ["From", raw.from], ["To", raw.to], ["Taxes", raw.taxes], ["Clock", raw.clock], ["Notes", raw.labels.join(", ")],
  ];
  return (
    <table>
      <caption>What it copied</caption>
      <tbody>
        {rows.map(([name, text], i) => text && <tr key={i}><th scope="row">{name}</th><td>{text}</td></tr>)}
      </tbody>
    </table>
  );
}
