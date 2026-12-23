// A picture on its way in: one ticket, one file, and no picture without an owner.
import { describe, expect, test, vi } from "vitest";
import { api, internal } from "../../convex/_generated/api";
import {
  at, begin, fakeClock, files, GO, good, hush, key, post, room, rows, sent, start, started, typed, upload, view, type T,
} from "./game";

fakeClock();

const NO_TICKET = { problem: "That picture was replaced or took too long. Send it again." };
const beginDemo = async (t: T, n = 1) => good(await t.mutation(api.demo.begin, { playerKey: key(n) }));
const demos = (t: T) => t.run(ctx => ctx.db.query("demos").collect());
/** The pictures the app holds, and the ones its rows name. */
const held = async (t: T) => ({
  stored: (await files(t)).sort(),
  named: [...await rows(t), ...await demos(t)].flatMap(row => row.storageId ?? []).sort(),
});
async function playing(count = 2) {
  const made = await started(count);
  await at(made.t, 1000);
  return made;
}

test("the address is one of ours, never a link into the storage", async () => {
  const { t, code } = await playing();
  const { uploadUrl } = good(await begin(t, code, 1));
  const { uploadUrl: other } = await beginDemo(t);
  for (const url of [uploadUrl, other]) expect(url).toMatch(/^https:\/\/test\.invalid\/api\/upload\?ticket=[0-9a-f-]{36}$/);
  expect(uploadUrl).not.toBe(other);
});

test("only the ticket's hash is kept, and it goes when the ticket is used", async () => {
  const { t, code } = await playing();
  const { uploadUrl } = good(await begin(t, code, 1));
  const ticket = new URL(uploadUrl).searchParams.get("ticket")!;
  expect(JSON.stringify(await rows(t))).not.toContain(ticket);
  const hash = (await rows(t))[0]!.ticket!;
  expect(hash).toMatch(/^[0-9a-f]{64}$/);
  expect(JSON.stringify([await view(t, code, 1), await view(t, code, 2)])).not.toContain(hash);
  good(await upload(t, uploadUrl));
  expect((await rows(t))[0]).not.toHaveProperty("ticket");
  good(await upload(t, (await beginDemo(t)).uploadUrl));
  expect((await demos(t))[0]).not.toHaveProperty("ticket");
});

describe.each(["round", "demo"] as const)("for a %s", kind => {
  const opened = async () => {
    const { t, code } = await playing();
    return { t, uploadUrl: kind === "round" ? good(await begin(t, code, 1)).uploadUrl : (await beginDemo(t)).uploadUrl };
  };

  test.each([
    ["PNG", [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], "image/png"],
    ["JPEG", [0xff, 0xd8, 0xff, 0xe0], "image/jpeg"],
    ["WebP", [...Buffer.from("RIFF\0\0\0\0WEBP")], "image/webp"],
  ])("a %s is stored as what it is, whatever it says it is", async (_, bytes, type) => {
    const { t, uploadUrl } = await opened();
    const answer = await post(t, uploadUrl, [new Uint8Array(bytes)], { "Content-Type": "text/html" });
    expect([answer.status, await answer.json()]).toEqual([200, { ok: true }]);
    const { stored, named } = await held(t);
    expect(stored).toHaveLength(1);
    expect(named).toEqual(stored);
    expect(await t.run(ctx => ctx.db.system.get("_storage", stored[0]!))).toMatchObject({ contentType: type, size: bytes.length });
  });

  test("a ticket is good for one file, even for two sent at once", async () => {
    const { t, uploadUrl } = await opened();
    const both = await Promise.all([upload(t, uploadUrl), upload(t, uploadUrl)]);
    expect(both).toContainEqual({ ok: true });
    expect(both).toContainEqual(NO_TICKET);
    expect(await upload(t, uploadUrl)).toEqual(NO_TICKET);
    expect((await held(t)).stored).toHaveLength(1);
  });

  test("a refused file uses the ticket up too", async () => {
    const { t, uploadUrl } = await opened();
    expect(await upload(t, uploadUrl, ["hello"])).toEqual({ problem: "Send a screenshot as a picture." });
    expect(await upload(t, uploadUrl)).toEqual(NO_TICKET);
    expect(await files(t)).toEqual([]);
  });
});

test.each(["", "?ticket=", "?ticket=nobody-gave-this-out", "?other=1"])("nothing is taken without a ticket: %j", async query => {
  const { t, code } = await playing();
  await sent(t, code, 1); // rows without a ticket aren't found by asking for none
  await t.run(ctx => ctx.db.insert("demos", { keyHash: "k", status: "sending" }));
  const answer = await t.fetch(`/upload${query}`, { method: "POST", body: "x" });
  expect([answer.status, await answer.json()]).toEqual([403, NO_TICKET]);
  expect(await files(t)).toHaveLength(1);
});

test("no more of a file is read than it takes to know it's too big", async () => {
  const { t, code } = await playing();
  const { uploadUrl } = good(await begin(t, code, 1));
  let [read, stopped] = [0, false];
  const MB = 1024 * 1024;
  const body = new ReadableStream<Uint8Array>({
    pull(more) {
      read += MB;
      if (read > 20 * MB) return more.close();
      more.enqueue(new Uint8Array(MB));
    },
    cancel() { stopped = true; },
  }, { highWaterMark: 0 });
  const answer = await t.fetch(`/upload${new URL(uploadUrl).search}`, { method: "POST", body, duplex: "half" } as RequestInit);
  expect([answer.status, await answer.json()]).toEqual([413, { problem: "That picture is too big." }]);
  expect(stopped).toBe(true);
  expect(read).toBeLessThanOrEqual(4 * MB);
});

test("a site on another address may send here, and is told so before it does", async () => {
  const { t, code } = await playing();
  const ask = await t.fetch("/upload", { method: "OPTIONS",
    headers: { Origin: "http://localhost:4995", "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "content-type" } });
  expect(ask.status).toBe(204);
  expect(ask.headers.get("access-control-allow-origin")).toBe("*");
  expect(ask.headers.get("access-control-allow-methods")).toBe("POST");
  expect(ask.headers.get("access-control-allow-headers")).toBe("Content-Type");
  const { uploadUrl } = good(await begin(t, code, 1));
  for (const status of [200, 403]) { // or the browser hides the answer from the page
    const answer = await post(t, uploadUrl);
    expect(answer.status).toBe(status);
    expect(answer.headers.get("access-control-allow-origin")).toBe("*");
  }
});

describe("no picture is ever without an owner", () => {
  test("a newer attempt ends the older ticket, and deletes the older picture at once", async () => {
    const { t, code } = await playing();
    const first = good(await begin(t, code, 1));
    const second = good(await begin(t, code, 1));
    expect(await upload(t, first.uploadUrl)).toEqual(NO_TICKET);
    expect(await files(t)).toEqual([]);
    good(await upload(t, second.uploadUrl));
    good(await begin(t, code, 1));
    expect(await files(t)).toEqual([]);
  });

  test("a newer attempt while the older file is still arriving: the older one isn't stored", async () => {
    const { t, code } = await playing();
    const { uploadUrl } = good(await begin(t, code, 1));
    const to = (await t.mutation(internal.arrival.take, { ticket: new URL(uploadUrl).searchParams.get("ticket")! }))!;
    const second = good(await begin(t, code, 1));
    const bytes = new Uint8Array([0xff, 0xd8, 0xff]).buffer;
    expect(await t.mutation(internal.arrival.keep, { to, bytes })).toEqual({ ok: true }); // no news to whoever moved on
    expect(await files(t)).toEqual([]);
    good(await upload(t, second.uploadUrl));
    expect(await held(t)).toMatchObject({ stored: [expect.any(String)] });
  });

  test("an upload that breaks off leaves nothing, and they can send again", async () => {
    hush();
    const { t, code } = await playing();
    const { uploadUrl } = good(await begin(t, code, 1));
    const body = new ReadableStream({ start: more => more.error(new Error("gone")) });
    await t.fetch(`/upload${new URL(uploadUrl).search}`, { method: "POST", body, duplex: "half" } as RequestInit).catch(() => {});
    expect(await files(t)).toEqual([]);
    await sent(t, code, 1);
  });

  test("if the picture can't be put on its row, it isn't stored either", async () => {
    hush();
    const { t, code } = await playing();
    const { uploadUrl } = good(await begin(t, code, 1));
    const { Workpool } = await import("@convex-dev/workpool");
    vi.mocked(Workpool.prototype.enqueueAction).mockRejectedValueOnce(new Error("no room in the queue"));
    await post(t, uploadUrl).catch(() => {});
    expect(await files(t)).toEqual([]);
  });

  test("someone removed from the room can't send with the ticket they had", async () => {
    const { t, code, ids } = await playing();
    const { uploadUrl } = good(await begin(t, code, 2));
    await t.run(ctx => ctx.db.patch("players", ids[1] as never, { removed: true }));
    expect(await upload(t, uploadUrl)).toEqual(NO_TICKET);
    expect(await files(t)).toEqual([]);
  });

  test("a whole round, with every way to lose a picture, leaves only the ones on its rows, and the wipe takes those", async () => {
    const { t, code } = await playing(3);
    await sent(t, code, 1);
    await sent(t, code, 1);
    const typedOver = good(await begin(t, code, 2));
    good(await typed(t, code, 2));
    good(await upload(t, typedOver.uploadUrl)); // quietly not kept
    const late = good(await begin(t, code, 3));
    vi.setSystemTime(GO + 111_000);
    expect(await upload(t, late.uploadUrl)).toEqual({ problem: "That arrived too late for this round." });
    const { stored, named } = await held(t);
    expect(stored).toHaveLength(1);
    expect(named).toEqual(stored);
    const [{ _id: roundId }] = await t.run(ctx => ctx.db.query("rounds").collect());
    await t.mutation(internal.cleanup.wipeOverdue, { roundId });
    expect(await held(t)).toEqual({ stored: [], named: [] });
  });
});

test("the picture's network address is taken as it arrives", async () => {
  const { t, code } = await playing();
  const home = t.withRequestMetadata({ ip: "203.0.113.7" }) as unknown as T;
  const { uploadUrl } = good(await begin(t, code, 1));
  good(await upload(home, uploadUrl));
  expect((await rows(t))[0]!.address).toMatch(/^[0-9a-f]{64}$/);
});

test("before anyone plays there is no ticket to be had", async () => {
  const { t, code } = await room(2);
  expect(await begin(t, code, 1)).toHaveProperty("problem");
  good(await start(t, code));
  expect(await begin(t, code, 1)).toHaveProperty("problem");
  expect(await rows(t)).toEqual([]);
});
