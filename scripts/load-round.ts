// 12 connections play live rounds in a sample room with typed prices: `npm run load`.
// For every phone it measures how long before `revealAt` the result arrived, and how far apart the flips
// would be. A phone flips when its own estimate of the server's time reaches `revealAt`, or when the
// result arrives if that is later. All 12 share this computer's clock, so the flips can be compared.
// Leaves what it makes behind.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { ConvexClient } from "convex/browser";
import { api } from "../convex/_generated/api.js";

if (!process.env.CONVEX_URL && existsSync(".env.local")) process.loadEnvFile(".env.local");
const url = process.env.CONVEX_URL || process.env.VITE_CONVEX_URL;
assert(url, "Set CONVEX_URL, or VITE_CONVEX_URL in .env.local.");

const PLAYERS = 12;
const ROUNDS = Number(process.env.ROUNDS ?? 3);
const MAX_SPREAD_MS = 1_000;
// No rounds would pass without measuring anything.
assert(Number.isInteger(ROUNDS) && ROUNDS > 0, "ROUNDS must be a whole number, 1 or more.");

const phones = Array.from({ length: PLAYERS }, (_, i) => ({
  name: `Phone ${i + 1}`,
  playerKey: Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("hex"),
  client: new ConvexClient(url),
  offset: 0, // server time minus this computer's
  results: new Map<number, { at: number; revealAt: number }>(),
  seen: false,
}));
type Phone = (typeof phones)[number];

// As the page does it (src/lib/serverClock.ts): the quickest of five trips.
async function measureClock(phone: Phone) {
  let quickest = Infinity;
  for (let i = 0; i < 5; i++) {
    const sentAt = Date.now();
    const serverAt = await phone.client.mutation(api.time.now, {});
    const receivedAt = Date.now();
    if (receivedAt - sentAt >= quickest) continue;
    quickest = receivedAt - sentAt;
    phone.offset = serverAt - (sentAt + receivedAt) / 2;
  }
}

async function until(what: string, ms: number, done: () => boolean) {
  const end = Date.now() + ms;
  while (!done()) {
    assert(Date.now() < end, `Gave up waiting for ${what}`);
    await sleep(20);
  }
}

const [host, ...guests] = phones;
const me = (phone: Phone) =>
  ({ nickname: phone.name, device: "phone" as const, tzOffsetMin: 60, playerKey: phone.playerKey });
const failures: string[] = [];

try {
  const made = await host.client.mutation(api.rooms.create, {
    target: { kind: "ride", app: "uber", appName: "Uber", pickup: "Station", dropoff: "Airport", option: "UberX" },
    isSample: true, ...me(host),
  });
  assert(!("problem" in made), JSON.stringify(made));
  const { code } = made;
  await Promise.all(guests.map(async (phone) => {
    const joined = await phone.client.mutation(api.rooms.join, { code, ...me(phone) });
    assert(!("problem" in joined), `${phone.name}: ${JSON.stringify(joined)}`);
  }));
  await Promise.all(phones.map(measureClock));
  for (const phone of phones) {
    phone.client.onUpdate(api.rooms.view, { code, playerKey: phone.playerKey }, (view) => {
      const at = Date.now();
      phone.seen = true;
      const round = view?.round;
      if (round?.result && !phone.results.has(round.number)) {
        phone.results.set(round.number, { at, revealAt: round.revealAt! });
      }
    });
  }
  await until("every phone to see the room", 20_000, () => phones.every((p) => p.seen));
  console.log(`Room ${code} on ${url}, ${PLAYERS} connections.`);

  let lastGoAt = 0;
  for (let number = 1; number <= ROUNDS; number++) {
    // Until the last round's cards have flipped, start gives back that round's GO.
    let goAt = lastGoAt;
    for (let tries = 0; goAt <= lastGoAt; tries++) {
      assert(tries < 50, "The next round never started");
      if (tries) await sleep(200);
      const started = await host.client.mutation(api.rounds.start, { code, playerKey: host.playerKey });
      assert(!("problem" in started), JSON.stringify(started));
      goAt = started.goAt;
    }
    lastGoAt = goAt;
    await sleep(Math.max(0, goAt - host.offset - Date.now()) + 250);

    await Promise.all(phones.map(async (phone, i) => {
      const edits = { priceText: `₦${(7_000 + number * 1_000 + i * 37).toLocaleString("en-US")}`, option: "UberX" };
      const sent = await phone.client.mutation(api.capture.typeInstead, { code, playerKey: phone.playerKey, edits });
      assert(!("problem" in sent), `${phone.name}: ${JSON.stringify(sent)}`);
    }));
    await until(`every phone to get round ${number}'s result`, 30_000,
      () => phones.every((p) => p.results.has(number)));

    const got = phones.map((phone) => {
      const { at, revealAt } = phone.results.get(number)!;
      return { lead: revealAt - (at + phone.offset), flip: Math.max(at, revealAt - phone.offset) };
    });
    const flips = got.map((g) => g.flip);
    const spread = Math.max(...flips) - Math.min(...flips);
    console.log(`Round ${number}: ms before revealAt, phones 1 to ${PLAYERS}: `
      + `${got.map((g) => Math.round(g.lead)).join(" ")}. Flips ${Math.round(spread)} ms apart.`);
    const late = got.filter((g) => g.lead <= 0).length;
    if (late) failures.push(`Round ${number}: ${late} of ${PLAYERS} got the result after revealAt.`);
    if (spread >= MAX_SPREAD_MS) failures.push(`Round ${number}: flips ${Math.round(spread)} ms apart.`);
  }
  console.log(failures.length ? `FAIL\n${failures.join("\n")}`
    : `PASS: all ${PLAYERS} had every result before revealAt, and flips within ${MAX_SPREAD_MS} ms.`);
  if (failures.length) process.exitCode = 1;
} finally {
  await Promise.all(phones.map((p) => p.client.close()));
}
