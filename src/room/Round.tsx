import { useMutation } from "convex/react";
import { type ReactNode, useRef, useState } from "react";
import { api } from "../../convex/_generated/api";
import type { Edits } from "../../shared/match";
import { GO_DELAY_MS } from "../../shared/times";
import { useScreen, useTitle } from "../lib/arrive";
import { useReadingSpan } from "../lib/sentry";
import { useServerNow } from "../lib/serverClock";
import { useSoundAt } from "../lib/sound";
import { useLasting, usePassed, useSecondsLeft } from "../lib/when";
import { Capture } from "./Capture";
import { CheckYours } from "./CheckYours";
import { Countdown } from "./Countdown";
import { Frame } from "./Frame";
import { Lobby } from "./Lobby";
import { useOwnDevices } from "./onYourOwn";
import { Reveal, type View } from "./Reveal";
import type { Seat } from "./seat";
import { type Step, stepOf, typeBy } from "./step";
import { useHostGone } from "./TakeOver";
import { TypePrice } from "./TypePrice";
import { usePastedPicture } from "./usePastedPicture";
import { useSend } from "./useSend";
import { Reading, Waiting, Watching } from "./Waiting";

type Screen = Step | "type";

const BLACK: Screen[] = ["countdown", "reading", "waiting", "watching", "reveal"];
const SLOW_MS = 8_000;
const LINE_MS = 8_000;
const OPEN: Step[] = ["capture", "reading", "check"]; // a price can still be sent or typed

// Everything someone in a room sees. Give it a new key for each round, so nothing is left over.
export function Round({ view, seat }: { view: View; seat: Seat }) {
  const { round, players, meId, target, code } = view;
  const { now, ready } = useServerNow();
  const gone = usePassed(round?.goAt ?? null); // draws again at GO, and at the end of the 90 seconds
  const over = usePassed(round?.captureEndsAt ?? null);
  const seconds = useSecondsLeft(round?.goAt ?? 0);
  useSoundAt(round?.playing ? round.goAt : null, "go");
  useSoundAt(round?.playing ? round.revealAt : null, "flip");
  const mine = round?.mine;
  const { send, sending: uploading, arrived, problem, shot } = useSend(seat, mine?.status === "retake" ? mine.attempt : null);
  const sending = uploading || (mine?.status === "sending" && mine.attempt === arrived);
  const [typing, setTyping] = useState(false);
  const [late, setLate] = useState<string | null>(null); // said to someone whose picture came after the end
  const picker = useRef<HTMLInputElement>(null);
  const start = useMutation(api.rounds.start);
  const typeInstead = useMutation(api.capture.typeInstead);
  const confirm = useMutation(api.capture.confirm);
  const hostGone = useHostGone(view);
  const own = useOwnDevices(view);

  // Until the server's time is known nobody can say that GO has passed, and the countdown says so.
  // Once a moment has passed, a small correction of the clock doesn't bring back the screen before it.
  const passed = over ? round!.captureEndsAt : gone ? round!.goAt : -Infinity;
  const step = stepOf(round, ready ? Math.max(now(), passed) : -Infinity, sending, view.isHost);
  const open = OPEN.includes(step);
  const screen: Screen = open && typing ? "type" : step;
  useScreen(screen);
  // For someone who's looking at another tab. It's GO until their price is in.
  useTitle(open ? "GO" : step === "countdown" && ready ? `${Math.min(GO_DELAY_MS / 1000, Math.max(1, seconds))}` : `Room ${code}`);
  useReadingSpan(sending, step, mine);
  const take = open && !over ? send : null; // null once a picture would come too late
  // The file picker can still be open when the time ends.
  const tooLate = over ? () => setLate(`The 90 seconds are up.${open ? " Your earlier screenshot still counts." : ""}`) : null;
  usePastedPicture(take ?? (open ? tooLate : null));

  const slow = useLasting(step === "reading", SLOW_MS);
  const told = useLasting(problem !== null, LINE_MS);
  const lateTold = useLasting(late !== null, LINE_MS);
  // The GO screen shows a problem next to its button. On the others it's about an earlier picture that still counts.
  const line = late && !lateTold ? late : open && screen !== "capture" && !told ? problem : null;
  const choose = () => picker.current?.click();
  const type = () => setTyping(true);
  const room = { meId, players: own ? players.map((p) => ({ ...p, nickname: own[p.playerId] ?? p.nickname })) : players };

  const screens: Record<Screen, () => ReactNode> = {
    lobby: () => <Lobby view={view} seat={seat} />,
    countdown: () => <Countdown goAt={round!.goAt} />,
    capture: () => (
      <Capture
        round={round!}
        players={players}
        target={target}
        sending={sending}
        problem={problem}
        onChoose={choose}
        onType={type}
      />
    ),
    type: () => (
      <TypePrice
        target={target}
        confirmBy={typeBy(round!, sending, over)}
        onSend={(edits) => typeInstead({ ...seat, edits })}
        onBack={() => setTyping(false)}
      />
    ),
    reading: () => <Reading round={round!} {...room} onType={slow ? type : null} />,
    check: () => (
      <CheckYours
        key={mine!.attempt}
        target={target}
        mine={mine!}
        shot={shot?.attempt === mine!.attempt ? shot.url : null}
        onConfirm={(edits: Edits) => confirm({
          entryId: mine!.entryId, playerKey: seat.playerKey, edits,
          attempt: mine!.attempt,
        })}
        onSendAnother={take && choose}
        sending={sending}
      />
    ),
    waiting: () => <Waiting round={round!} {...room} />,
    watching: () => <Watching view={view} seat={seat} hostGone={hostGone} />,
    reveal: () => <Reveal view={view} seat={seat} onAgain={() => start(seat)} />,
  };

  return (
    <Frame code={code} black={BLACK.includes(screen)}>
      {screens[screen]()}
      {line && <p className="line" role="alert">{line}</p>}
      <p className="unseen" aria-live="assertive">{step === "capture" && !mine && "Go. Take your screenshot now."}</p>
      <input
        ref={picker}
        type="file"
        accept="image/*"
        hidden
        aria-label="Your screenshot"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = ""; // so the same picture can be chosen again
          if (file) void (take ?? tooLate)?.(file);
        }}
      />
    </Frame>
  );
}
