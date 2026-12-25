// Every sentence here has a test behind it. Change what the app does and this page together.
import { Link } from "wouter";
import { MODEL_COMPANY } from "../../shared/readerModel";
import { Top } from "../components/Top";
import { useTitle } from "../lib/arrive";
import "./privacy.css";

export function Privacy() {
  useTitle("Privacy");
  return (
    <>
      <Top />
      <main className="page privacy">
        <h1>Privacy</h1>
        <ul className="short">
          <li>Nobody else in the room ever sees your screenshot.</li>
          <li>An AI made by {MODEL_COMPANY} reads it. We delete it 1 hour after the round.</li>
          <li>No sign-up, no trackers. The room goes after about a day.</li>
        </ul>

        <div className="parts">
          <section>
            <h2>What we take</h2>
            <p>
              What you’re looking up, if you open the room. Your nickname, whether you’re on a phone or a laptop, your time
              zone’s offset, your screenshot and your price. No sign-up, no email, and we never ask your device where it is.
            </p>
            <p>Hidden data in a picture, such as where it was taken, is removed before it leaves your device.</p>
          </section>

          <section>
            <h2>Who sees it</h2>
            <p>Nobody else in your room ever sees your screenshot.</p>
            <p>
              Everyone in the room sees what the host typed as the thing to look up, pickup and drop-off included. They
              see your nickname, your device, and whether you’re there and have sent a price.
            </p>
            <p>
              Only once everyone is in or out of time do they see your price and currency, what your screen said about
              taxes, time and offers, and whether you typed it. When a screen doesn’t match, everyone sees what
              differed, in the words on your screen. If someone is left out, everyone sees why.
            </p>
          </section>

          <section>
            <h2>Who reads it</h2>
            <p>
              Your screenshot is read by an AI made by {MODEL_COMPANY}, reached through Convex. It’s sent only to providers
              that promise not to keep it. Convex also runs our server and stores what’s listed here.
            </p>
            <p>
              Our pages reach you through Vercel, so it sees your network address and which page you opened. Your
              screenshot and your price don’t pass through it.
            </p>
          </section>

          <section>
            <h2>When it goes</h2>
            <p>Your screenshot, and the full reading of it, are deleted 1 hour after the round.</p>
            <p>
              If you try the reader without a room, the picture is deleted once it’s read, and the text within an hour.
            </p>
            <p>
              The price you confirmed, the notes shown beside it, and a few words from your screen, such as its clock or
              what didn’t match, stay with the room, as do the time you confirmed and any yes or no to showing the round.
              They and the names go when it does, about 24 hours after it was opened.
            </p>
            <p>To stop abuse we count tries against a scrambled form of your network address, for up to about 25 hours.</p>
          </section>

          <section>
            <h2>What can become public</h2>
            <p>
              If everyone we compared says yes, the <Link href="/rounds">public rounds page</Link> shows the round’s app,
              ride or hotel, currency, number of prices, gap and date. If everyone says yes to a replay, our home page shows
              each price, when it was locked in, whether on a phone or a laptop, the app, option, result and date, and how
              many others played. Neither has names or places, and both stay when the room goes.
            </p>
          </section>

          <section>
            <h2>In your browser</h2>
            <p>
              A random key, so you keep your seat, your nickname for next time and, if you turn sound on, that you did.
              We set no cookies, and there are no ads or trackers.
            </p>
          </section>

          {import.meta.env.VITE_SENTRY_DSN && ( // what src/lib/sentry.ts lets through, and only if it's on
            <section>
              <h2>If something breaks</h2>
              <p>
                If the app breaks, your browser tells Sentry, a company that collects error reports, what kind of error it
                was, where in our code and when, the app’s version, your browser and its version, and which page you were
                on. When a screenshot has been read, it also sends how long that took.
              </p>
              <p>
                It never sends your name, a price, your screenshot or the room’s code, and we ask Sentry not to note your
                network address.
              </p>
            </section>
          )}
        </div>

        <p>
          <Link href="/">Go to the home page</Link>
        </p>
      </main>
    </>
  );
}
