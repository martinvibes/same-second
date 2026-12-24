// Hotels to try. Every hotel in here is made up.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api, internal } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import type { Target } from "../../shared/types";
import { good, key, START, type T } from "./game";
import { initTest } from "./setup";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(START);
});
afterEach(() => void vi.useRealTimers());

const DAY = 86_400_000;
const url = "https://www.booking.com/hotel/xx/test-one.html";
const hotel = { name: "Test Hotel One", city: "Testville", url, room: "Double room", lastSeenAt: START - DAY };
const add = (t: T, change: Partial<typeof hotel> = {}) => t.mutation(internal.samples.upsert, { ...hotel, ...change });
const list = (t: T) => t.query(api.samples.list, {});
const me = (n = 1) => ({ nickname: `P${n}`, device: "laptop" as const, tzOffsetMin: 60, playerKey: key(n) });
const open = (t: T, sampleId: Id<"samples">, n = 1) => t.mutation(api.samples.open, { sampleId, ...me(n) });
const GONE = { problem: "That hotel is no longer on our list. Pick another." };

test("with none stored, the list is empty", async () => {
  expect(await list(initTest())).toEqual([]);
});

test("the list says which hotel, where and when, and nothing else", async () => {
  const t = initTest();
  const id = await add(t);
  expect(await list(t)).toEqual([{ id, name: "Test Hotel One", city: "Testville", lastSeenAt: START - DAY }]);
});

test("one last seen 15 days ago isn't listed, one seen 14 days ago is, and the newest comes first", async () => {
  const t = initTest();
  // The test database moves its clock on by 1 ms with each row, hence the second to spare.
  await add(t, { name: "Fourteen", url: `${url}14`, lastSeenAt: START - 14 * DAY + 1000 });
  await add(t, { name: "Fifteen", url: `${url}15`, lastSeenAt: START - 15 * DAY });
  await add(t);
  expect((await list(t)).map(sample => sample.name)).toEqual(["Test Hotel One", "Fourteen"]);
});

test("the same link again updates the hotel it already has", async () => {
  const t = initTest();
  const id = await add(t);
  expect(await add(t, { url: `${url}?aid=1&label=x`, name: "New name", lastSeenAt: START })).toBe(id);
  expect(await list(t)).toEqual([{ id, name: "New name", city: "Testville", lastSeenAt: START }]);
});

test.each([
  ["a link that isn't a hotel's page", { url: "https://www.booking.com/searchresults.html" }, "hotel"],
  ["no name", { name: " " }, "hotel"], ["no city", { city: "\u200b" }, "Type the city."], ["no room", { room: "" }, "room"],
  ["a date that hasn't come", { lastSeenAt: START + 1000 }, "in milliseconds"],
  ["seconds instead of milliseconds", { lastSeenAt: START / 1000 }, "in milliseconds"],
])("%s is refused, out loud", async (_, change, why) => {
  const t = initTest();
  await expect(add(t, change)).rejects.toThrow(why);
  expect(await list(t)).toEqual([]);
});

test("a round on one is a sample, for the hotel, room and dates the server chose", async () => {
  const t = initTest();
  const { code } = good(await open(t, await add(t)));
  expect(await t.query(api.rooms.view, { code, playerKey: key(1) })).toMatchObject({
    isSample: true, isHost: true,
    target: {
      kind: "hotel", app: "booking", appName: "Booking.com", url, hotelName: "Test Hotel One", option: "Double room",
      checkIn: "2027-01-13", checkOut: "2027-01-14", guests: 2,
    },
  });
});

test("the browser has no say in whether it counts", async () => {
  const t = initTest();
  const sampleId = await add(t);
  await expect(t.mutation(api.samples.open, { sampleId, ...me(), isSample: false } as never)).rejects.toThrow("isSample");
  const target: Target = { kind: "ride", app: "uber", appName: "Uber", pickup: "Station", dropoff: "Airport", option: "UberX" };
  await expect(t.mutation(api.rooms.create, { target, ...me(), isSample: false } as never)).rejects.toThrow("isSample");
});

test.each([
  ["the same link", url, true],
  ["the same link with what a phone adds to it", `${url}?aid=1&label=x`, true],
  ["another hotel", "https://www.booking.com/hotel/xx/test-two.html", false],
])("a room someone makes themselves, on %s", async (_, link, isSample) => {
  const t = initTest();
  await add(t, { lastSeenAt: START - 30 * DAY }); // off the list by now, and still one of ours
  const target: Target = {
    kind: "hotel", app: "booking", appName: "Booking.com", url: link, hotelName: "My own name for it", option: "Suite",
    checkIn: "2027-02-01", checkOut: "2027-02-03", guests: 1,
  };
  const { code } = good(await t.mutation(api.rooms.create, { target, ...me() }));
  expect(await t.query(api.rooms.view, { code, playerKey: key(1) })).toMatchObject({ isSample });
});

test("the dates roll forward by themselves", async () => {
  const t = initTest();
  const id = await add(t);
  vi.setSystemTime(START + DAY);
  const { code } = good(await open(t, id));
  const view = await t.query(api.rooms.view, { code, playerKey: key(1) });
  expect(view!.target).toMatchObject({ checkIn: "2027-01-20", checkOut: "2027-01-21" });
});

test("one that has gone from the list, or was deleted, can't be opened", async () => {
  const t = initTest();
  const id = await add(t);
  vi.setSystemTime(START + 13 * DAY + 1000);
  expect(await list(t)).toEqual([]);
  expect(await open(t, id)).toEqual(GONE);
  await t.run(ctx => ctx.db.delete("samples", id));
  expect(await open(t, id)).toEqual(GONE);
});

test("opening one follows the same rules as any room", async () => {
  const t = initTest();
  const sampleId = await add(t);
  expect(await t.mutation(api.samples.open, { sampleId, ...me(), nickname: " " })).toEqual({ problem: "Type a nickname." });
  for (let i = 0; i < 10; i++) good(await open(t, sampleId));
  expect(await open(t, sampleId)).toEqual({ problem: "Too many rooms opened. Try again in a few minutes." });
  good(await open(t, sampleId, 2));
});
