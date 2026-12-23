// Two full rounds on a running backend, with 12 separate connections: `npm run test:live`.
// Uses only public functions and a room marked as a sample. Leaves what it makes behind.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { crc32, deflateSync } from "node:zlib";
import { ConvexClient } from "convex/browser";
import type { FunctionReturnType } from "convex/server";
import { api } from "../../convex/_generated/api.js";

if (!process.env.CONVEX_URL && existsSync(".env.local")) process.loadEnvFile(".env.local");
const url = process.env.CONVEX_URL || process.env.VITE_CONVEX_URL;
assert(url, "Set CONVEX_URL, or VITE_CONVEX_URL in .env.local.");

type View = NonNullable<FunctionReturnType<typeof api.rooms.view>>;
const PLAYERS = 12;

const phones = Array.from({ length: PLAYERS }, (_, i) => ({
  name: `Phone ${i + 1}`,
  playerKey: Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("hex"),
  client: new ConvexClient(url),
  id: "",
  updates: [] as { at: number; view: View }[],
}));
type Phone = (typeof phones)[number];

// A different price for every phone in every round.
const price = (round: number, i: number) => 7_000 + round * 1_000 + i * 37 + 13;
const written = (amount: number) => `₦${amount.toLocaleString("en-US")}`;

/** Every number and text anywhere in a message. */
const values = (data: unknown): unknown[] =>
  data !== null && typeof data === "object" ? Object.values(data).flatMap(values) : [data];

/** Fails if a message about a running round holds anyone else's price, in any form. */
// The whole view, but for the room code, which is random and could look like a price.
function checkSecret(me: number, view: View) {
  const { round } = view;
  if (!round || round.state !== "running") return;
  assert.equal(round.result, null, `${phones[me].name} got a result while the round was running`);
  const seen = values({ ...view, code: "" });
  for (let other = 0; other < PLAYERS; other++) {
    if (other === me) continue;
    const amount = price(round.number, other);
    const forms = [String(amount * 100), written(amount).slice(1), String(amount)];
    const leaked = seen.some(v => v === amount * 100 || v === amount
      || (typeof v === "string" && forms.some(f => v === f || (f.includes(",") && v.includes(f)))));
    assert(!leaked, `${phones[me].name} got ${phones[other].name}'s price before the reveal`);
  }
}

async function until<R>(what: string, ms: number, check: () => R | undefined | false): Promise<R> {
  const end = Date.now() + ms;
  for (;;) {
    const found = check();
    if (found) return found;
    assert(Date.now() < end, `Gave up waiting for ${what}`);
    await sleep(20);
  }
}

const resultsOf = (phone: Phone, number: number) =>
  phone.updates.filter(u => u.view.round?.number === number && u.view.round.result);

/** A real PNG, but of nothing: blue and white stripes. */
function picture(size = 128): Uint8Array<ArrayBuffer> {
  const chunk = (name: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(name), data]);
    const [length, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
    length.writeUInt32BE(data.length);
    sum.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, sum]);
  };
  const header = Buffer.alloc(13); // size, size, 8 bits a channel, colour without see-through
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 2], 8);
  const lines = Array.from({ length: size }, (_, y) =>
    Buffer.concat([Buffer.from([0]), Buffer.alloc(size * 3, y % 32 < 16 ? Buffer.from([40, 90, 200]) : 255)]));
  return new Uint8Array(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header), chunk("IDAT", deflateSync(Buffer.concat(lines))), chunk("IEND", Buffer.alloc(0))]));
}

/** Sends a picture and waits to be told what became of it: no AI, or not a price screen. */
async function sendPicture(code: string, phone: Phone) {
  let started = await phone.client.mutation(api.capture.begin, { code, playerKey: phone.playerKey });
  for (let tries = 0; "problem" in started && started.problem === "Wait for GO." && tries < 50; tries++) {
    await sleep(200);
    started = await phone.client.mutation(api.capture.begin, { code, playerKey: phone.playerKey });
  }
  assert(!("problem" in started), JSON.stringify(started));
  const { entryId, attempt, uploadUrl } = started;
  const from = performance.now();
  const upload = await fetch(uploadUrl, { method: "POST", headers: { "Content-Type": "image/png" }, body: picture() });
  assert(upload.ok, `Upload answered ${upload.status}`);
  const { storageId } = await upload.json();
  const done = await phone.client.mutation(api.capture.finish,
    { entryId, attempt, storageId, playerKey: phone.playerKey });
  assert(!("problem" in done), JSON.stringify(done));
  const mine = await until("the picture's outcome", 60_000, () => {
    const latest = phone.updates.at(-1)?.view.round?.mine;
    return (latest?.status === "check" || latest?.status === "retake") && latest;
  });
  const took = Math.round(performance.now() - from);
  assert(mine.status === "retake" || mine.aiDown, `A picture of stripes was read: ${JSON.stringify(mine.raw)}`);
  console.log(`A picture: ${mine.aiDown ? "no AI, so type it" : "not a price screen"}, ${took} ms after upload.`);
}

async function playRound(code: string, number: number, silent: number, after: number): Promise<number> {
  const [host] = phones;
  // Until the last round's cards have flipped, start gives back that round's GO.
  let goAt = after;
  while (goAt <= after) {
    const result = await host.client.mutation(api.rounds.start, { code, playerKey: host.playerKey });
    assert(!("problem" in result), JSON.stringify(result));
    goAt = result.goAt;
    if (goAt <= after) await sleep(200);
  }
  await sleep(Math.max(0, goAt - Date.now()) + 250);

  const senders = phones.slice(0, PLAYERS - silent);
  // In the first round one phone sends a picture, and then types like the rest.
  if (number === 1) await sendPicture(code, senders[1]);
  const sentAt = performance.now();
  await Promise.all(senders.map(async (phone, i) => {
    const args = { code, playerKey: phone.playerKey, edits: { priceText: written(price(number, i)), option: "UberX" } };
    let result = await phone.client.mutation(api.capture.typeInstead, args);
    // This computer's clock may be ahead of the server's.
    for (let tries = 0; "problem" in result && result.problem === "Wait for GO." && tries < 50; tries++) {
      await sleep(200);
      result = await phone.client.mutation(api.capture.typeInstead, args);
    }
    assert(!("problem" in result), `${phone.name}: ${JSON.stringify(result)}`);
  }));
  const accepted = performance.now() - sentAt;

  await until(`every phone to get round ${number}'s result`, 200_000,
    () => phones.every(p => resultsOf(p, number).length > 0));
  await sleep(2_000); // anything late, such as a second reveal, would show up now

  const arrived = phones.map(p => resultsOf(p, number)[0].at);
  const reveals = new Set(phones.flatMap(p => resultsOf(p, number).map(u =>
    JSON.stringify([u.view.round!.revealAt, u.view.round!.result]))));
  assert.equal(reveals.size, 1, "Phones disagree about the result, or it was revealed twice");
  for (const phone of phones) {
    const states = phone.updates.filter(u => u.view.round?.number === number).map(u => u.view.round!.state);
    assert(!states.slice(states.indexOf("revealed")).includes("running"), `${phone.name} saw the round reopen`);
    assert(states.includes("running"), `${phone.name} never saw the round running`);
  }

  const { verdict, prices } = resultsOf(host, number)[0].view.round!.result!;
  // Joining at once leaves the players in no particular order.
  assert.deepEqual(prices.map(p => [p.playerId, p.amountMinor]).sort(),
    senders.map((p, i) => [p.id, price(number, i) * 100]).sort());
  assert.equal(verdict.kind, "different");
  assert.deepEqual([verdict.lowIds, verdict.highIds], [[senders[0].id], [senders.at(-1)!.id]]);
  assert.deepEqual(verdict.absent.map(a => [a.playerId, a.why]).sort(),
    phones.slice(PLAYERS - silent).map(p => [p.id, "missing"]).sort());

  console.log(`Round ${number}: ${senders.length} sent, ${silent} sent nothing. All sends accepted in `
    + `${Math.round(accepted)} ms. From the first phone getting the result to the last: `
    + `${Math.round(Math.max(...arrived) - Math.min(...arrived))} ms.`);
  return goAt;
}

try {
  const [host, ...guests] = phones;
  const me = (phone: Phone) =>
    ({ nickname: phone.name, device: "phone" as const, tzOffsetMin: 60, playerKey: phone.playerKey });
  const made = await host.client.mutation(api.rooms.create, {
    target: { kind: "ride", app: "uber", appName: "Uber", pickup: "Station", dropoff: "Airport", option: "UberX" },
    isSample: true, ...me(host),
  });
  assert(!("problem" in made), JSON.stringify(made));
  const { code } = made;
  await Promise.all(guests.map(async phone => {
    const joined = await phone.client.mutation(api.rooms.join, { code, ...me(phone) });
    assert(!("problem" in joined), `${phone.name}: ${JSON.stringify(joined)}`);
  }));
  const failures: unknown[] = [];
  for (const [i, phone] of phones.entries()) {
    phone.client.onUpdate(api.rooms.view, { code, playerKey: phone.playerKey }, view => {
      if (!view) return;
      phone.id = view.meId;
      phone.updates.push({ at: performance.now(), view });
      try {
        checkSecret(i, view);
      } catch (error) {
        failures.push(error);
      }
    }, error => failures.push(error));
  }
  await until("every phone to see the room", 20_000, () => phones.every(p => p.updates.length > 0));
  console.log(`Room ${code} on ${url}, ${PLAYERS} connections.`);

  const first = await playRound(code, 1, 0, 0);
  await playRound(code, 2, 3, first);

  assert.deepEqual(failures, []);
  console.log(`No phone got another's price early. ${phones.reduce((n, p) => n + p.updates.length, 0)} updates checked.`);
} finally {
  await Promise.all(phones.map(p => p.client.close()));
}
