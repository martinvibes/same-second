import { useMutation } from "convex/react";
import { type ChangeEvent, type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { readHotelLink } from "../../shared/links";
import { cleanTarget, type TargetField } from "../../shared/target";
import type { AppId, Target } from "../../shared/types";
import { Problem } from "../components/Problem";
import { Unconnected } from "../components/Unconnected";
import { useAct } from "../lib/act";
import { useTitle } from "../lib/arrive";
import { convex } from "../lib/convex";
import { deviceKind, getNickname, getPlayerKey, rememberNickname, tzOffsetMin } from "../lib/identity";
import { useServerNow } from "../lib/serverClock";
import { Field, isAboutNickname } from "../room/Field";
import { Frame } from "../room/Frame";

type Kind = Target["kind"];

const KINDS: [Kind, string][] = [["ride", "Ride"], ["hotel", "Hotel room"]];
const APPS: Record<Kind, [AppId, string][]> = {
  ride: [["uber", "Uber"], ["bolt", "Bolt"], ["other", "Other"]],
  hotel: [["booking", "Booking.com"], ["other", "Other"]],
};

export function NewRound() {
  useTitle("Start a round");
  if (!convex) return <Unconnected />;
  return (
    <Frame>
      <div className="scene">
        <main className="scene-body">
          <Ask>
            <h1>What is everyone looking up?</h1>
          </Ask>
        </main>
      </div>
    </Frame>
  );
}

type AskProps = {
  children: ReactNode; // the heading, and whatever goes above the choices
  first?: Kind;
  sampleId?: Id<"samples">; // a hotel of ours instead of one that's typed
  state?: object; // for the room's place in the browser's history
  onBegin?: () => void; // each time something in here is typed, chosen or has the cursor put in it
  waits?: boolean; // for what goes above the choices
};

// Also the form on /solo.
export function Ask({ children, first = "ride", sampleId, state, onBegin, waits }: AskProps) {
  const [kind, setKind] = useState<Kind>(first);
  const [apps, setApps] = useState<Record<Kind, AppId>>({ ride: "uber", hotel: "booking" });
  const create = useMutation(api.rooms.create);
  const openSample = useMutation(api.samples.open);
  const { act, busy, problem, field } = useAct();
  const { now } = useServerNow();
  const [, go] = useLocation();
  const app = apps[kind];
  const today = () => new Date(now()).toISOString().slice(0, 10);
  const touched = useRef(new Set<string>());

  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    const element = form.current!;
    const begin = ({ target }: FocusEvent) => (target as Element).matches("input, button") && onBegin?.();
    element.addEventListener("focusin", begin);
    return () => element.removeEventListener("focusin", begin);
  }, [onBegin]);

  function changed({ target }: ChangeEvent<HTMLFormElement>) {
    onBegin?.();
    touched.current.add(target.name);
    if (target.name !== "url") return;
    // What the link says goes into the fields nobody has touched, in place of what the last link said.
    const said = { hotelName: "", checkIn: "", checkOut: "", guests: 2, ...readHotelLink(target.value, today()) };
    for (const [name, value] of Object.entries(said)) {
      if (!touched.current.has(name)) (target.form.elements.namedItem(name) as HTMLInputElement).value = String(value);
    }
  }

  async function make(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const typed = new FormData(event.currentTarget);
    const nickname = String(typed.get("nickname"));
    const me = { nickname, playerKey: getPlayerKey(), device: deviceKind(), tzOffsetMin: tzOffsetMin() };
    const made = await act(async () => {
      if (sampleId) return openSample({ sampleId, ...me });
      const checked = cleanTarget(readTarget(kind, app, typed), today());
      if ("problem" in checked) return { problem: checked.problem, field: checked.field && `${kind} ${checked.field}` };
      return create({
        target: checked.target, ...me,
        isSample: new URLSearchParams(window.location.search).get("sample") === "1", // our own test rooms
      });
    });
    if (!made) return;
    rememberNickname(nickname);
    go(`/r/${made.code}`, { state });
  }

  const about = isAboutNickname(problem) ? "nickname" : field;
  const wrong = (name: TargetField, of = kind) => (about === `${of} ${name}` ? problem : null);

  return (
    <form className={waits ? "ask waits" : "ask"} onSubmit={make} onChange={changed} ref={form} noValidate>
      {children}
      <fieldset className="fields" hidden={!!sampleId} disabled={!!sampleId}>
        <Choice legend="Ride or hotel room" options={KINDS} value={kind} onPick={setKind} />
        <Choice legend="App" options={APPS[kind]} value={app} onPick={(picked) => setApps({ ...apps, [kind]: picked })} />
        {app === "other" && (
          <>
            <Field label={kind === "ride" ? "Name of the app" : "Name of the site"} name="appName" problem={wrong("appName")} />
            <p className="aside">We haven’t tried this one ourselves.</p>
          </>
        )}

        {/* Both stay on the page, so changing your mind doesn't lose what you typed. */}
        <fieldset className="fields" hidden={kind !== "ride"} disabled={kind !== "ride"}>
          <Field label="Pickup" name="pickup" problem={wrong("pickup", "ride")} />
          <Field label="Drop-off" name="dropoff" problem={wrong("dropoff", "ride")} />
          <Field label="Ride type" name="option" problem={wrong("option", "ride")} />
        </fieldset>
        <fieldset className="fields" hidden={kind !== "hotel"} disabled={kind !== "hotel"}>
          <Field label="Link to the hotel’s page" name="url" type="url" problem={wrong("url", "hotel")} />
          <Field label="Hotel" name="hotelName" problem={wrong("hotelName", "hotel")} />
          <Field label="Room" name="option" problem={wrong("option", "hotel")} />
          <div className="pair">
            <Field label="Check-in" name="checkIn" type="date" problem={wrong("checkIn", "hotel")} />
            <Field label="Check-out" name="checkOut" type="date" problem={wrong("checkOut", "hotel")} />
          </div>
          <Field label="Guests" name="guests" type="number" inputMode="numeric" min={1} max={12} defaultValue={2}
            problem={wrong("guests", "hotel")} />
        </fieldset>
      </fieldset>

      <Field label="Your nickname" name="nickname" defaultValue={getNickname()} problem={about === "nickname" ? problem : null} />
      <Problem>{about ? null : problem}</Problem>
      <button type="submit" className="button wide" aria-busy={busy}>
        Make the room
      </button>
    </form>
  );
}

function readTarget(kind: Kind, app: AppId, typed: FormData): Target {
  const text = (name: string) => String(typed.get(name) ?? "");
  const shared = { app, appName: text("appName"), option: text("option") };
  if (kind === "ride") return { kind, ...shared, pickup: text("pickup"), dropoff: text("dropoff") };
  return {
    kind, ...shared, url: text("url"), hotelName: text("hotelName"),
    checkIn: text("checkIn"), checkOut: text("checkOut"), guests: Number(text("guests")),
  };
}

type ChoiceProps<T> = { legend: string; options: [T, string][]; value: T; onPick: (value: T) => void };

function Choice<T extends string>({ legend, options, value, onPick }: ChoiceProps<T>) {
  return (
    <fieldset className="pick">
      <legend className="unseen">{legend}</legend>
      {options.map(([option, name]) => (
        <label key={option}>
          <input type="radio" name={legend} checked={option === value} onChange={() => onPick(option)} />
          {name}
        </label>
      ))}
    </fieldset>
  );
}
