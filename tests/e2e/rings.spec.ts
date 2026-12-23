// Two devices whose own clocks disagree by 7 minutes still do everything at the same moment.
// Also here because it needs the same rooms: 12 people on a narrow phone.
import { type Browser, devices, expect, type Page, test } from "@playwright/test";
import { needsBackend } from "./play";

needsBackend();

const AHEAD_MS = 7 * 60_000;
const BEAT_MS = 10_000;

/** A page on a device of its own, whose clock is `ahead`. It notes when its screen turns yellow. */
async function device(browser: Browser, ahead: number): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.addInitScript((ms) => {
    const Right = Date;
    // Only the clock on the wall is wrong. Timers and performance.now() count as they always do.
    globalThis.Date = class extends Right {
      constructor(...args: [] | [number]) {
        super(...(args.length ? args : [Right.now() + ms]) as [number]);
      }
      static override now = () => Right.now() + ms;
    } as DateConstructor;
    new MutationObserver(() => {
      if (document.querySelector(".scene.now")) (window as any).yellowAt ??= performance.timeOrigin + performance.now();
    }).observe(document, { childList: true, subtree: true });
  }, ahead);
  return page;
}

async function makeRoom(page: Page): Promise<string> {
  await page.goto("/new?sample=1");
  await page.getByLabel("Pickup").fill("Test Road");
  await page.getByLabel("Drop-off").fill("Test Airport");
  await page.getByLabel("Ride type").fill("Comfort");
  await page.getByLabel("Your nickname").fill("Name one");
  await page.getByRole("button", { name: "Make the room" }).click();
  await page.waitForURL(/\/r\/\d{4}$/);
  return page.url();
}

async function joinRoom(page: Page, room: string, nickname: string) {
  await page.goto(room);
  await page.getByLabel("Your nickname").fill(nickname);
  await page.getByRole("button", { name: "Join" }).click();
  await page.getByText("Waiting for Name one to start.").waitFor();
}

test("both home pages show the same ring", async ({ browser }) => {
  const pages = await Promise.all([device(browser, 0), device(browser, AHEAD_MS)]);
  for (const page of pages) {
    await page.goto("/");
    await page.getByText("Both rings turn together.").waitFor(); // the server's time has arrived
  }
  const rings = () =>
    Promise.all(pages.map((page) => page.locator("canvas").evaluate((ring: HTMLCanvasElement) => ring.toDataURL())));
  // Two seconds in, the phones lie still with their prices up, and which are green changes every beat.
  const nextStill = () =>
    pages[0]!.waitForTimeout((BEAT_MS + 2_000 - (Date.now() % BEAT_MS)) % BEAT_MS);

  await nextStill();
  const [one, other] = await rings();
  await nextStill();
  const [next, otherNext] = await rings();
  expect(one === other, "the same phones are green").toBe(true);
  expect(next === otherNext, "and again in the next beat").toBe(true);
  expect(one === next, "which shows different ones").toBe(false);
});

test("both leave the countdown at the same moment", async ({ browser }) => {
  const [host, guest] = await Promise.all([device(browser, AHEAD_MS), device(browser, 0)]);
  await joinRoom(guest, await makeRoom(host), "Name two");
  await host.getByRole("button", { name: "Start the countdown" }).click();
  const started = Date.now();
  const yellow = await Promise.all([host, guest].map(async (page) => {
    await page.getByText("GO", { exact: true }).waitFor();
    return page.evaluate(() => (window as any).yellowAt as number);
  }));
  expect(Math.abs(yellow[0]! - yellow[1]!), "ms between the two screens").toBeLessThan(100);
  // Five seconds after the server heard Start, with time for a slow computer.
  expect(yellow[0]! - started, "ms after Start").toBeGreaterThan(4_000);
  expect(yellow[0]! - started, "ms after Start").toBeLessThan(6_500);
});

test("12 people with long names fit a phone 360 wide, in the lobby and after GO", async ({ browser }) => {
  test.slow(); // twelve pages
  const { defaultBrowserType: _, ...pixel } = devices["Pixel 7"];
  const host = await (await browser.newContext()).newPage();
  const room = await makeRoom(host);
  const guests: Page[] = [];
  for (let i = 2; i <= 12; i++) {
    const guest = await (await browser.newContext({ ...pixel, viewport: { width: 360, height: 740 } })).newPage();
    await joinRoom(guest, room, `${"W".repeat(18)}${i}`);
    guests.push(guest);
  }
  const phone = guests[0]!;
  const everyoneFits = async () => {
    await expect(phone.getByRole("listitem")).toHaveCount(12);
    // Not compared with innerWidth, which on a phone grows to fit whatever is too wide.
    expect(await phone.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
  };
  await everyoneFits();
  await host.getByRole("button", { name: "Start the countdown" }).click();
  await expect(phone.getByRole("button", { name: "Choose your screenshot" })).toBeInViewport({ ratio: 1, timeout: 10_000 });
  await everyoneFits();
});
