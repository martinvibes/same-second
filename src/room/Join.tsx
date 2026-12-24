import { useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { type FormEvent, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { api } from "../../convex/_generated/api";
import { JoinByCode } from "../components/JoinByCode";
import { Problem } from "../components/Problem";
import { useAct } from "../lib/act";
import { useScreen } from "../lib/arrive";
import { deviceKind, getNickname, rememberNickname, tzOffsetMin } from "../lib/identity";
import { Connecting } from "./Connecting";
import { Field, isAboutNickname } from "./Field";
import type { Seat } from "./seat";

const NO_ROOM = "No room has that code.";

type Found = Extract<FunctionReturnType<typeof api.rooms.peek>, { found: boolean }>;

// The door of a room: for someone with its code who isn't in it. `wasIn` is for a room that went while they were there.
export function Join({ seat, wasIn }: { seat: Seat; wasIn: boolean }) {
  const peek = useMutation(api.rooms.peek);
  const { act, problem } = useAct();
  const [room, setRoom] = useState<Found | null>(null);
  const knocked = useRef(false);

  const knock = useCallback(async () => {
    setRoom(null); // so that a second look shows
    const found = await act(() => peek(seat));
    if (found) setRoom(found);
  }, [act, peek, seat]);

  // Once: every look at a wrong code counts towards the limit on guessing.
  useEffect(() => {
    if (knocked.current) return;
    knocked.current = true;
    void knock();
  }, [knock]);

  if (problem) {
    return (
      <Closed title={problem}>
        <button type="button" className="button" onClick={knock}>
          Try again
        </button>
      </Closed>
    );
  }
  if (!room) return <Connecting />;
  const another = <JoinByCode open again={knock} />;
  if (!room.found) return <Closed title={wasIn ? "This room has closed." : NO_ROOM}>{another}</Closed>;
  if (room.removed) return <Closed title="The host removed you from this room.">{another}</Closed>;
  if (!room.open) return <Closed title={room.shut ?? "This room has stopped taking new people."}>{another}</Closed>;
  return <Introduce seat={seat} what={`${room.kind === "ride" ? "a ride" : "a hotel room"} on ${room.appName}`} />;
}

export const NoSuchRoom = () => <Closed title={NO_ROOM}><JoinByCode open /></Closed>;

function Closed({ title, children }: { title: string; children: ReactNode }) {
  useScreen(title); // reads it out
  return (
    <div className="scene">
      <main className="scene-body">
        <div className="ask">
          <h1>{title}</h1>
          {children}
        </div>
      </main>
    </div>
  );
}

function Introduce({ seat, what }: { seat: Seat; what: string }) {
  const join = useMutation(api.rooms.join);
  const { act, busy, problem } = useAct();
  const atName = isAboutNickname(problem);
  useScreen("join");

  async function enter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nickname = String(new FormData(event.currentTarget).get("nickname"));
    const joined = await act(() => join({ ...seat, nickname, device: deviceKind(), tzOffsetMin: tzOffsetMin() }));
    if (joined) rememberNickname(nickname);
  }

  return (
    <div className="scene">
      <main className="scene-body">
        <form className="ask" onSubmit={enter} noValidate>
          <h1>Everyone here is looking up {what}.</h1>
          <Field label="Your nickname" name="nickname" defaultValue={getNickname()} problem={atName ? problem : null} />
          <Problem>{atName ? null : problem}</Problem>
          <button type="submit" className="button wide" aria-busy={busy}>
            Join
          </button>
        </form>
      </main>
    </div>
  );
}
