# Hackathon log

- **Project:** Same Second
- **Event:** Build Break
- **What it does:** A live room for checking the price of the same ride or hotel on several devices at the same moment. Every price stays hidden until all are in, then they flip together. A whole round works in two browsers on the live app, with typed prices.
- **Live app:** https://samesecond.vercel.app
- **Demo video:** https://youtu.be/i0ISklTroXs
- **Repo:** https://github.com/martinvibes/same-second
- **Frontend:** Convex static hosting (https://necessary-shrimp-839.convex.site), with Vercel forwarding the short address to it
- **Convex deployment:** necessary-shrimp-839
- **Components:** @convex-dev/static-hosting, @convex-dev/presence, @convex-dev/rate-limiter, @convex-dev/workpool, @convex-dev/aggregate
- **Partner stack:** convex, sentry
- **Convex features:** schema with indexes, queries, mutations, registered components, internal actions, internal mutations, scheduled functions, cron jobs, file storage, AI Gateway
- **Auth:** none
- **AI models:** anthropic/claude-haiku-5.5, through the Convex AI Gateway (not switched on in the live app yet, and not yet run on a real screenshot)
- **Started:** 2026-12-22T21:45:55Z
- **Last updated:** 2026-12-25T18:58:36Z

## Partner evidence

- **Convex:** five registered components (presence, the rate limiter, the workpool and the aggregate are in use), room, player, round and entry tables, queries and mutations, scheduled functions, file storage and an AI Gateway call (`convex/convex.config.ts`, `convex/schema.ts`, `convex/rooms.ts`, `convex/presence.ts`, `convex/limits.ts`, `convex/buckets.ts`, `convex/rounds.ts`, `convex/capture.ts`, `convex/settle.ts`, `convex/readerCheck.ts`, `convex/reader.ts`, `convex/reading.ts`, `convex/readPicture.ts`, `convex/picture.ts`, `convex/budget.ts`, `convex/time.ts`, `convex/cleanup.ts`, `convex/expiry.ts`, `convex/crons.ts`, `convex/demo.ts`, `convex/samples.ts`, `convex/publish.ts`, `convex/recordings.ts`)
- **Sentry:** error reports from the live app, each rebuilt without names, prices, screenshots or room codes, with source maps (`src/lib/sentry.ts`, `src/lib/sentrySdk.ts`, `src/components/Crash.tsx`, `src/main.tsx`, `vite.config.ts`, `package.json`)

## Log

### 2026-12-22 - 39b2fac
Started the app: a home page with the two ways in, and a "not ready yet" page
for the parts still to come (`src/App.tsx`, `src/pages/Home.tsx`). Registered
five Convex components with an empty schema (`convex/convex.config.ts`,
`convex/schema.ts`) and added tests for the pages and the component setup
(`tests/`). Not deployed yet.

### 2026-12-22 - 4afd446
Added the rules for reading prices and clocks and for deciding whether a
round's prices are different, the same or can't be compared, all as plain code
with tests (`shared/money.ts`, `shared/clock.ts`, `shared/comparable.ts`,
`convex/verdict.ts`, `tests/unit/`). When a text could mean two things, no
value is guessed.

### 2026-12-22 - ccbaa52
Added the screenshot reader: a model copies the text off one image, with zero
data retention asked for, and isn't told what the round is for
(`convex/reader.ts`). Plain code then matches that text to the round and asks
the owner where the screen doesn't settle it (`shared/match.ts`,
`shared/screenText.ts`). Added a script to measure reading accuracy on real
screenshots, with internal functions that delete each upload after reading it
(`scripts/reader-accuracy.ts`, `convex/readerCheck.ts`). Tested with a mock
model only: the reader hasn't run on a real screenshot yet, and nothing is
deployed. Convex features: internal actions, internal mutations, file storage,
AI Gateway.

### 2026-12-23 - 62ce4a9
Tightened the reader after review. Tax wording counts only when the whole text
is understood, so "Includes VAT. Excludes city tax" is reported as unclear
instead of as included (`shared/screenText.ts`). A failed read now says whether
the model or the service failed (`convex/reader.ts`), and the accuracy script
deletes every upload whose read didn't finish (`scripts/readerRun.ts`,
`convex/readerCheck.ts`). Made the repo public. Still tested with a mock model
only, and nothing is deployed.

### 2026-12-23 - 78533d6
Ran the price code on the data Consumer Reports released from the September
2025 Instacart study by Consumer Reports, Groundwork Collaborative and More
Perfect Union: 69 of 96 items had more than one price, with an average gap of
11.8% among those and a largest gap of 23.4% (they published 74%, 13% and 23%).
None of those three groups is involved in this app. Added a proof page at
`/proof`, not linked from the home page yet, that shows both sets of numbers
from one totals file (`scripts/proof-cr.ts`, `scripts/crPrices.ts`,
`src/data/proof.json`, `src/pages/Proof.tsx`). The study's files are downloaded
when needed and not kept in the repo. Screenshot reading accuracy isn't
measured yet, and nothing is deployed.

### 2026-12-23 - 9462d15
Added rooms on the server: open one with a 4-digit code, join it, see who is
there, take over from a host who has been gone for 30 seconds, and remove
someone (`convex/rooms.ts`, `convex/door.ts`, `convex/roomView.ts`,
`convex/players.ts`, `convex/presence.ts`, `convex/schema.ts`). A device keeps
its own secret key and only the key's hash is stored. Guessing codes, opening
rooms and joining are limited (`convex/limits.ts`). What a room looks up is
checked, and tracking parameters are dropped from Booking.com links
(`shared/target.ts`, `shared/links.ts`). Ran creating, joining and viewing on a
local Convex backend as well as in tests. No screens for rooms yet, no rounds,
old rooms aren't deleted yet, and nothing is deployed. Convex features: tables
and indexes, queries, mutations, presence and rate limiter components.

### 2026-12-23 - d80c1e6
Hardened the rooms after review. Opening rooms and wrong codes are now limited
by network address as well as by device, because a script can make up device
keys; only a hash of the address is used (`convex/address.ts`,
`convex/limits.ts`). Heartbeats are limited, so one player can't become too big
to remove. A new host gets the same 30 seconds as the first. Text that looks
blank is refused, look-alike nicknames with invisible characters are caught, and
every Booking.com link has to be a hotel page (`shared/text.ts`,
`shared/target.ts`, `shared/links.ts`). Tried bursts of 200 calls on a local
Convex backend: while one address floods the app with wrong codes, some of its
own calls fail with a write conflict, and people at other addresses still get in
(36 of 36 right codes answered in the review's run, on a local backend with
stand-in addresses). 200 rooms opened at once from one address fail about half
the time in the same way. Whether a caller can fake the address on a deployed backend
isn't checked yet: the local one accepts a faked header. Nothing is deployed.

### 2026-12-23 - 203fdca
Designed the app's look and built the home page. The headline sits inside a ring
of 60 phones that all turn over together (`src/ring/`). What the ring shows
depends only on the time, so two devices whose clocks agree turn over at the
same moment. It stays still for anyone who asks their device for less movement,
and can be paused. The page also shows how a round works and the result of our
price check, read from `src/data/proof.json`, and has a box for joining with a
4-digit code. Fonts are served by the app, not by Google. Added the clock and
styles for the room screens (`src/ring/Dial.tsx`, `src/room/room.css`); those
screens aren't built yet, so the buttons still lead to a page that says so.
Nothing is deployed.

### 2026-12-23 - aacd579
Added the round on the server: the host starts it, everyone gets the same GO
time, each person sends a picture or types their price, confirms it, and all
prices are revealed together (`convex/rounds.ts`, `convex/capture.ts`,
`convex/settle.ts`, `convex/roundView.ts`, `convex/reading.ts`,
`convex/turn.ts`, `convex/validators.ts`). Until the reveal nobody is sent
another person's price, reading or picture, and every deadline is checked on the
server, with a hard stop 80 seconds after the 90 seconds to send end. Ran two
full rounds with 12 connections on a local Convex backend 5 times
(`tests/live/round.ts`): no connection got another's price early, all the
typed prices of a round were accepted within 339 to 696 ms, and the result
reached the last connection 5 to 17 ms after the first. All of that was on one
computer with typed prices. Screenshots aren't read yet, there are no screens
for rounds, and nothing is deployed. One older test of the app-wide limit on
wrong codes fails now and then (2 of 40 runs on the code before this change).
Convex features: tables and indexes, queries, mutations, scheduled functions,
file storage.

### 2026-12-23 - 8942cc8
Added what every room screen stands on (`src/lib/`): a secret key per browser,
a clock that follows the server's and stays right after a laptop sleeps
(`convex/time.ts`, `src/lib/serverClock.ts`), and a step that shrinks a
screenshot on the device and drops its location and other hidden data before
anything is sent (`src/lib/image.ts`). Tried the shrinking in Chrome with tall,
wide, broken and mislabelled pictures (`tests/e2e/image.spec.ts`).

### 2026-12-23 - 26f3be4
Screenshots are now read inside a round (`convex/reading.ts`,
`convex/picture.ts`, `convex/budget.ts`, `convex/show.ts`). A queue reads up to
12 at once with two tries each. If the AI is down or a limit is reached, the
person types their price and the round still ends on time. Limits: 6 pictures a
minute per player, 300 readings a day per network address and $5 of AI a day.
Neither the address nor the text of a screenshot goes into anything Convex
schedules, because Convex keeps those records for 7 days. On a local backend
with no AI, a picture came back as "type it" in 1.2 to 1.5 seconds, and 12 at
once were counted exactly. Not tried with the real AI yet. Convex features:
workpool component, internal actions, internal mutations, file storage.

### 2026-12-23 - 5535cc0
Built the screens: open a room, join by code or QR code, the lobby, the
countdown, sending or typing a price, checking what was read, and the reveal
with who to book with, a fair split and running it again (`src/pages/`,
`src/room/`). "Start a round" on the home page now really starts one. Two real
browsers play a whole round in a test while every message to one of them is
recorded: the other's price is in none of them until every price is locked in,
and GO and the flip reach both within 250 ms on one computer
(`tests/e2e/round.spec.ts`).

### 2026-12-23 - f1d6690
Checked every page and every screen of a round with axe at phone and laptop
size, and played a whole round with the keyboard alone
(`tests/e2e/a11y.spec.ts`). Added a sound for GO and the flip, off until
someone turns it on (`src/lib/sound.ts`), a plain message when the room someone
is in has closed, and the README. Still not deployed.

### 2026-12-23 - 7771821
Added error monitoring with Sentry that rebuilds each event without room codes,
names, prices or keys (`src/lib/`). It is off until a project key is set, so
nothing has been sent yet. Added a load test with 12 connections
(`scripts/load-round.ts`): on one computer the flip reached all of them within
6 ms of each other. Every push now runs the types, all tests, the build, a
secret scan and the browser tests with a whole round against a local Convex
server (`.github/workflows/`).

### 2026-12-23 - 362763d
Screenshots and what was read from them are deleted an hour after the round, and
the room with its people and prices about 24 hours after it opened (`convex/cleanup.ts`,
`convex/expiry.ts`, `convex/crons.ts`), with a page that says what is kept and for how long
(`src/pages/Privacy.tsx`). Running the clean-up on a real local backend showed
that its second page of rows failed, which the test library hadn't noticed. It
was fixed and run again there. Convex features: cron jobs, scheduled functions,
paginated queries, file storage.

### 2026-12-23 - fbe381e
Two devices whose own clocks were 7 minutes apart reached GO within 4 ms of each
other in both runs measured, on one computer in real browsers
(`tests/e2e/rings.spec.ts`). A full room of 12 people with long names fits a
narrow phone. The home page's ring now turns on the server's time, so every
visitor sees the same one at the same moment (`src/pages/Home.tsx`). The app also
says before someone locks in a price that it won't be compared, and why
(`src/room/TypePrice.tsx`, `shared/match.ts`).

### 2026-12-23 - f9351ac
Added a way in for one person with a laptop and a phone (`src/pages/Solo.tsx`):
the room shows a QR code, the phone joins as the second shopper, and the round is
a normal one. A browser test reads the QR code off the screen and plays it to the
end (`tests/e2e/solo.spec.ts`). The same page lets anyone try the screenshot
reader on its own, in a queue of its own so it never holds up a round
(`convex/demo.ts`, `convex/demoReading.ts`). It has not read a real screenshot
yet. If the server fails to answer once in the middle of a round, the round now
stays on screen and the app asks again (`src/room/useView.ts`,
`tests/e2e/dropped.spec.ts`). Convex features: a second workpool, file storage,
cron jobs, live queries.

### 2026-12-23 - 81b9881
People can now agree to show a round in public (`convex/publish.ts`,
`src/room/Publish.tsx`, `src/pages/Rounds.tsx`). It takes a yes from everyone
whose price was compared, and only prices read from a screenshot count. What
becomes public is one line without names, places or prices. The page has no
rounds yet and says so. A second, separate question asks whether the home page may
replay a round (`convex/recordings.ts`, `src/components/Replay.tsx`); without a
recording the home page shows none. Both questions close when the next round
starts or someone compared is removed (`convex/consent.ts`). Convex features: the
aggregate component, mutations that read and write in one step, live queries.

### 2026-12-24 - 59e294a
Made the screenshot reader hold up when 12 people send a picture at the same
moment. Each step of the job that reads a picture is now tried again if it loses
to another write, and is safe to repeat (`convex/again.ts`, `convex/readPicture.ts`).
Measured on a local backend with a stand-in for the AI: of 300 pictures, 2 were
paid for twice and 1 reading was lost; after the change, none were. One network
address can now spend $1 of the $5 a day, in place of the old count of 300 readings
(`convex/budget.ts`). A picture the AI service refuses isn't sent twice, and its
owner types the price. On the phone, a second screenshot that fails no longer
costs the first one, and a price confirmed while a new screenshot is on its way
is never lost (`src/room/useSend.ts`, `convex/turn.ts`). The reader still hasn't
run on a real screenshot. Convex features: the workpool with retries, the rate
limiter counting money, mutations that are safe to repeat.

### 2026-12-24 - a1ad169
Reviewed the whole app twice, once on the server side and once by playing 15 rooms
in Chrome, and fixed what came up. A screenshot now goes in as the argument of a
mutation that checks it and stores it in the same step as its row
(`convex/capture.ts`, `convex/picture.ts`, `src/lib/sendPicture.ts`), so one try
stores one picture of 2 MB at most. Our first version of that fix used an HTTP
action, and uploads that never finished could stop the whole website. With 40
unfinished calls held open on a local backend, the website still answers within 10
ms. Joining, pictures and public rounds are now limited by network address too
(`convex/buckets.ts`), and a public round can be taken down (`convex/publish.ts`).
In the room, the host can remove someone who left after a round, GO shows what to
look up, whoever locks in first sees how long the others have, and someone who
joins at the result waits for the next round (`src/room/`). A pasted Booking.com
link fills in the dates, the guests and the hotel's name, from the text of the link
alone (`shared/links.ts`). The reader still hasn't run on a real screenshot, and
nothing is deployed. Convex features: mutations that store files, the rate limiter
counting in the background.

### 2026-12-24 - 761dd09
Pictures that arrive at the same instant can clash in the database, and after the 90
seconds a clash used to lose a picture without a word. The browser now sends it
again, only when Convex says it was a write conflict (`src/lib/sendPicture.ts`).
Twelve pictures sent at once to a local backend, after the 90 seconds, were all
kept. The room also takes the round's word over the upload's own answer
(`src/room/useSend.ts`), so a picture that arrived is never reported as failed when
only the answer got lost.

### 2026-12-25 - 7e82246
The app is live at https://samesecond.vercel.app. Convex runs the backend and serves
the website, and Vercel only forwards the short address to it
(`short-address/vercel.json`). On the live app, four browser tests pass, whole rounds
among them, and 12 connections from one computer played three rounds: every result
arrived more than a second before the flip, and the flips were 19 ms apart. In a
second run no price reached another connection early. 75 wrong codes with 75 made-up
addresses in 17 seconds were held to what one address may have. In the first
12-device run some connections dropped for about a second when everyone joined at
once. One cause was a join counter shared by everyone on a network, so joins are now
counted a moment later (`convex/buckets.ts`). When 11 devices join one room within
the same few milliseconds some still reconnect once, and all of them get in. The AI
reader isn't on yet: the project is a temporary one, which Convex doesn't let use the
AI Gateway, so prices are typed. Convex features: static hosting, the rate limiter
counting in the background, environment variables.

### 2026-12-25 - b24c5d3
Anyone who opens the long address Convex gave the site now lands on the same page at
https://samesecond.vercel.app (`src/lib/shortAddress.ts`, `src/main.tsx`), so there
is one address to share. Checked in Chrome on the live app, on four pages.

### 2026-12-25 - e3b2322
Sentry is on in the live app. A page crashed on purpose there reached Sentry with
the right line of `src/pages/Proof.tsx`, because each build now sends its source maps
(`vite.config.ts`, `package.json`) and the event keeps the id of the file that broke
(`src/lib/sentry.ts`). In the first test Sentry stored no network address but did
note a city, so the project now drops location too. A second crash was stored with
neither. Opening six live pages normally sent Sentry nothing. It also times how long
a screenshot takes to read, which hasn't run live because the AI reader isn't on.

### 2026-12-25 - 4680be2
Filming a live round for the demo video showed a fault at the reveal: while the
saving counted up, its last digit could drop to a second line. The digits now keep
one width and one line (`src/room/reveal.css`). The browser test of a whole round
fails without the fix, by 58 pixels, and passes with it (`tests/e2e/round.spec.ts`).
In the filmed round, three browsers on one computer were told to show GO within
17 ms of each other, and to flip within 12 ms.

### 2026-12-25 - 55b3b18
The live app's Convex project now belongs to the builder's own account, so it no longer
has an end date. It kept its name, `necessary-shrimp-839`, and this version was put on
it again afterwards. In the first live round after that, two browsers on one computer
flipped 801 ms apart, over the 250 ms the test allows (`tests/e2e/round.spec.ts`). The
same round then passed five times in a row, and 554 small requests over 45 seconds took
0.6 seconds at most. The cause of the one slow flip isn't known. The AI reader is still
off: it needs Convex's Starter plan.
