# Same Second

**Same ride. Same second. Who's paying more?**

You and a friend open the same ride in the same app and see two different prices. Neither of you can tell, because nobody sees anyone else's screen.

Same Second is a live room for finding out. Everyone checks the same ride or hotel room at the same moment on their own device and sends a screenshot. Every price stays hidden until all of them are in, then they all flip over together. The app says whether the prices can really be compared, how big the gap is, and whose phone to book on.

**Play it at [samesecond.vercel.app](https://samesecond.vercel.app).**

**[Watch the demo](https://youtu.be/i0ISklTroXs)** (66 seconds). The round in it is one unbroken take on the live app, with three browsers on one computer and sample prices typed in by us.

![The home page: sixty phones in a ring around the words Same ride. Same second. Who's paying more?](docs/images/home.png)

## Try it in 60 seconds

You need two devices, for example a laptop and a phone. No account.

| Do this | You will see |
|---|---|
| Press **Start a round** and type a ride or a hotel room | A room with a 4-digit code and a QR code |
| Scan the QR code with your phone | Your phone appears in the room on both screens |
| Press **Start the countdown** | Both screens count 3, 2, 1 and turn yellow at the same moment |
| Look the price up on each device, then send a screenshot or type it | "Locked in" on the other screen, and no price |
| Confirm what was read | Both prices flip at once, with the gap and which device to book on |

On your own? **I'm on my own** sets up a round for your own two devices.

## Why now

- Consumer Reports, June 2026: on all 30 Uber and Lyft routes it tested, riders fell into at least two price groups. The median gap between the low and the high group was 42.4%. ([data and method](https://github.com/consumerreports/lyft-uber))
- Which?, July 2024: one Amsterdam stay on Booking.com was £2,262 on a laptop and £1,943 on a phone. ([article](https://www.which.co.uk/policy-and-insight/article/which-booking-sites-investigation-finds-troubling-pricing-disparities-between-laptop-and-mobile-bookings-aKeUL3h5Mns8))

Those took an organised study. This takes two minutes and any group of friends. None of these organisations is involved in this app.

## How it works

1. The server picks one GO time, and every screen counts down to it on the server's clock, not its own.
2. Each person has 90 seconds to send a picture of their price. An AI copies the text off it and does nothing else.
3. Only you see what was read from your screen. You confirm it or correct it.
4. Plain, tested code decides. Another ride type, other dates, another currency or tax shown differently means "we can't compare these", not a made-up gap.
5. The server releases every price in one step, once all of them are locked in or time is up, so nobody can look early. Until then other devices are sent only that a price is in.

No robots visit any shop. Every price comes from a person's own screen.

## What Convex does here

The whole backend is Convex, and it serves the website too. Vercel only forwards a short address to it.

| Part | What it does for a round | Where |
|---|---|---|
| Live queries | Every screen in a room follows the same round without asking | [roundView.ts](convex/roundView.ts) |
| Mutations | A price locks in, or the round closes, exactly once, however many people press at the same moment | [capture.ts](convex/capture.ts), [settle.ts](convex/settle.ts) |
| Server time | GO and the flip are moments on the server's clock, sent ahead, that every screen follows | [time.ts](convex/time.ts), [settle.ts](convex/settle.ts) |
| Scheduled functions | The round's deadlines are kept even if every browser is closed | [rounds.ts](convex/rounds.ts) |
| File storage | A mutation takes the screenshot (PNG, JPEG or WebP, 2 MB at most) and stores it in the same step as its row. It's deleted an hour after the round | [picture.ts](convex/picture.ts) |
| AI Gateway | Reads the screenshot, with zero data retention asked for | [reader.ts](convex/reader.ts) |
| Presence | Shows who is really in the room, and lets someone take over when the host leaves | [presence.ts](convex/presence.ts) |
| Workpool | Reads up to 12 screenshots at once, tries twice, then lets you type | [reading.ts](convex/reading.ts) |
| Rate limiter | Stops code guessing, and holds any one network address to $1 of AI a day | [buckets.ts](convex/buckets.ts) |
| A table of our own | Adds up what the AI costs, and stops at $5 a day for everyone together | [budget.ts](convex/budget.ts) |
| Aggregate | Counts the rounds people agreed to publish | [publish.ts](convex/publish.ts) |
| Static hosting | Serves the website from the same deployment, behind a [short address](short-address/vercel.json) | [convex.config.ts](convex/convex.config.ts) |

## What Sentry does here

If a screen breaks on someone's phone in the middle of a round, [Sentry](https://sentry.io) tells us which line of our code did it. The names, prices, screenshots and room codes on that screen must not go with it, so nothing Sentry gathers by itself is passed on. Each report is rebuilt from a short list: the kind of error, the file and line, the app's version, the browser and the page, with the room's code cut out ([sentry.ts](src/lib/sentry.ts)). A [test](tests/unit/sentry.test.ts) puts made-up secrets into every way in and searches what would be sent. Sentry is also set not to keep network addresses or locations.

## What we measured

- **The price rules.** We ran them on the data Consumer Reports released from its 2025 Instacart study, and got 69 of 96 items with more than one price and an average gap of 11.8%. They published 74% and 13%. The `/proof` page shows both and why they differ. Run it yourself with `npm run proof`.
- **The secret.** Two real browsers play a whole round in our tests while every message to one of them is recorded. The other's price is in no message until every price is locked in ([round.spec.ts](tests/e2e/round.spec.ts)).
- **The timing.** In that test, on one computer, GO and the flip reach both browsers within 250 ms of each other. On the live app, with 12 connections from one computer, every result arrived more than a second before the flip, and the 12 flips were 19 ms apart. Run it yourself with `npm run load`.

## What it can't do

- It shows that prices were different, never why. Uber and Lyft say they don't set prices by person, and we can't see inside any app.
- It can't tell an edited screenshot from a real one. Play with people you trust.
- The AI reader isn't switched on in the live app yet, so prices are typed there. The AI Gateway needs Convex's Starter plan, which the project isn't on.
- We haven't measured how well the AI reads real screenshots yet. That's why you check every price before it counts, and why a price typed by hand is marked.
- In a ride app, prices also move by the minute. Everyone looks at the same moment to keep that small, and running it again shows if the gap stays.

## Run it

You need Node 22.18 or newer.

```sh
npm install
npm run dev        # starts Convex and the website
npm test           # rules, server and screens
npm run e2e        # two real browsers play a round (needs Chrome)
```

Without a Convex account, `CONVEX_AGENT_MODE=anonymous npm run dev` runs the backend on your own computer. The AI reader needs a Convex cloud deployment that may use the AI Gateway; without it, prices are typed.

Optional: `npx convex env set ADDRESS_SECRET <long random text>` mixes a secret into the hashes of network addresses that limits are counted by, so nobody who sees a hash can work out the address.

Optional: set `VITE_SENTRY_DSN` when building to turn on error reports. Without it, nothing from Sentry is downloaded. `npm run sourcemaps` then sends Sentry the source maps, so reports show our own lines (needs the Sentry CLI, signed in).

Built for [Build Break](https://buildbreak.sh). The build log is in [hackathon.md](hackathon.md). MIT licence.
