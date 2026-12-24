import { useState } from "react";
import { Link } from "wouter";
import { Crash } from "../components/Crash";
import { JoinByCode } from "../components/JoinByCode";
import { Phones } from "../components/Phones";
import { Replay } from "../components/Replay";
import { Top } from "../components/Top";
import proof from "../data/proof.json";
import { useTitle } from "../lib/arrive";
import { convex } from "../lib/convex";
import { deviceKind } from "../lib/identity";
import { useServerNow } from "../lib/serverClock";
import { usePrefersStill } from "../lib/still";
import { Ring } from "../ring/Ring";
import "./home.css";

const { items, itemsWithSeveralPrices, published } = proof.prices;
const studied = new Date(published.testedFrom).toLocaleDateString("en-GB", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

export function Home() {
  useTitle();
  const still = usePrefersStill();
  const [paused, setPaused] = useState(false);
  const { now, ready } = useServerNow();
  // Said when there's no recorded round to show in its place.
  const alsoOnPhone = (known: boolean) => deviceKind() === "laptop" && !still && (
    <p className="both">{known && ready && "Open this page on your phone too. Both rings turn together."}</p>
  );

  return (
    <div className="home">
      <Top />
      <main>
        <section className="stage">
          <Ring playing={!still && !paused} now={now} />
          <div className="pitch">
            <h1>
              <span>Same ride.</span> <span>Same second.</span> <span>Who’s paying more?</span>
            </h1>
            <p>Everyone checks the price at the same moment. Then every price flips at once.</p>
            <div className="ways">
              <Link href="/new" className="button">
                Start a round
              </Link>
              <Link href="/solo" className="button second">
                I’m on my own
              </Link>
            </div>
            <JoinByCode />
            {convex && (
              <Crash instead={alsoOnPhone(true)}>
                <Replay still={still} paused={paused} instead={alsoOnPhone} />
              </Crash>
            )}
          </div>
          {!still && (
            <button
              type="button"
              className="pause"
              aria-label={paused ? "Play the animation" : "Pause the animation"}
              onClick={() => setPaused(!paused)}
            >
              <svg viewBox="0 0 16 16" aria-hidden="true">
                {paused ? <path d="M4 2.5v11l9-5.5z" /> : <path d="M3.5 2.5h3v11h-3zM9.5 2.5h3v11h-3z" />}
              </svg>
            </button>
          )}
        </section>

        <section className="how" aria-labelledby="how">
          <h2 id="how">How a round works</h2>
          <ol>
            <li>
              <Phones states={["down", "down", "down"]} />
              <h3>Open the same ride</h3>
              <p>Or the same hotel room. Stop when you see the price.</p>
            </li>
            <li>
              <Phones states={["now", "now", "now"]} />
              <h3>Screenshot on GO</h3>
              <p>Every screen counts down to the same second.</p>
            </li>
            <li>
              <Phones states={["price", "lowest", "price"]} />
              <h3>See who pays less</h3>
              <p>All the prices flip together. Book on that phone.</p>
            </li>
          </ol>
        </section>

        <section className="fact" aria-labelledby="fact">
          <div className="items" aria-hidden="true">
            {Array.from({ length: items }, (_, i) => (
              <i key={i} className={i < itemsWithSeveralPrices ? "several" : undefined} />
            ))}
          </div>
          <h2 id="fact">
            {itemsWithSeveralPrices} of {items} grocery items had more than one price.
          </h2>
          <p>
            In {studied}, volunteers in a US study looked up the same Instacart groceries at the same time. We ran our
            price check on what they found.
          </p>
          <Link href="/proof">See how we checked</Link>
        </section>
      </main>

      <footer className="end">
        <p>We can show you that prices differ. We can’t tell you why.</p>
        <Link href="/rounds">Public rounds</Link>
        <Link href="/privacy">Privacy</Link>
        <a href="https://github.com/martinvibes/same-second">Code on GitHub</a>
      </footer>
    </div>
  );
}
