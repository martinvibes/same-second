import { useEffect } from "react";
import { GO_DELAY_MS } from "../../shared/times";
import { play } from "../lib/sound";
import { useServerNow } from "../lib/serverClock";
import { useReached, useSecondsLeft } from "../lib/when";
import { PHONES } from "../ring/beat";
import { Dial, litPhones } from "../ring/Dial";

// Five seconds on the server's clock, so every screen in the room shows the same number.
export function Countdown({ goAt }: { goAt: number }) {
  const { now, ready } = useServerNow();
  const seconds = useSecondsLeft(goAt);
  useEffect(() => {
    if (ready && seconds > 0) play("tick");
  }, [ready, seconds]);
  const lit = litPhones(goAt - now(), GO_DELAY_MS);
  // Draws again as the next phone goes out. A millisecond after, so rounding can't leave it lit.
  useReached(goAt - ((lit - 1) * GO_DELAY_MS) / PHONES + 1);

  return (
    <div className="scene hold">
      <main className="scene-body">
        <div className="dial">
          <Dial lit={ready ? lit : PHONES} dark />
          {/* A clock a moment behind would otherwise say 6, and the last frame 0. */}
          {ready && <div className="big" role="timer">{Math.min(GO_DELAY_MS / 1000, Math.max(1, seconds))}</div>}
        </div>
        <h1 className="asked">{ready ? "Have the price on your screen." : "Getting the time from the server."}</h1>
      </main>
    </div>
  );
}
