// Two devices whose own clocks disagree by 7 minutes still do everything at the same moment.
import { type Browser, expect, type Page, test } from "@playwright/test";
import { elsewhere } from "./backend.ts";

test.skip(elsewhere, "needs a server on this computer");

const AHEAD_MS = 7 * 60_000;
const BEAT_MS = 10_000;

// The server runs on this computer, so its time is the time here.
const untilIntoBeat = (ms: number) =>
  new Promise((done) => setTimeout(done, (BEAT_MS + ms - (Date.now() % BEAT_MS)) % BEAT_MS));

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

test("both home pages show the same ring", async ({ browser }) => {
  const pages = await Promise.all([device(browser, 0), device(browser, AHEAD_MS)]);
  for (const page of pages) {
    await page.goto("/");
    await page.getByText("Both rings turn together.").waitFor(); // the server's time has arrived
  }
  const rings = () => Promise.all(pages.map((page) => page.locator("canvas").evaluate((ring: HTMLCanvasElement) => ring.toDataURL())));

  // Two seconds in, the phones lie still with their prices up, and which are green changes every beat.
  await untilIntoBeat(2_000);
  const [one, other] = await rings();
  await untilIntoBeat(2_000);
  const [next, otherNext] = await rings();
  expect(one === other, "the same phones are green").toBe(true);
  expect(next === otherNext, "and again in the next beat").toBe(true);
  expect(one === next, "which shows different ones").toBe(false);
});

test("both leave the countdown at the same moment", async ({ browser }) => {
  const [host, guest] = await Promise.all([device(browser, AHEAD_MS), device(browser, 0)]);
  await host.goto("/new?sample=1");
  await host.getByLabel("Pickup").fill("Test Road");
  await host.getByLabel("Drop-off").fill("Test Airport");
  await host.getByLabel("Ride type").fill("Comfort");
  await host.getByLabel("Your nickname").fill("Name one");
  await host.getByRole("button", { name: "Make the room" }).click();
  await host.waitForURL(/\/r\/\d{4}$/);

  await guest.goto(host.url());
  await guest.getByLabel("Your nickname").fill("Name two");
  await guest.getByRole("button", { name: "Join" }).click();
  await guest.getByText("Waiting for Name one to start.").waitFor();

  await host.getByRole("button", { name: "Start the countdown" }).click();
  const started = Date.now();
  const yellow = await Promise.all([host, guest].map(async (page) => {
    await page.getByText("GO", { exact: true }).waitFor();
    return page.evaluate(() => (window as any).yellowAt as number);
  }));
  expect(Math.abs(yellow[0]! - yellow[1]!)).toBeLessThan(100);
  // Five seconds after the server heard Start, with time for a slow computer.
  expect(yellow[0]! - started).toBeGreaterThan(4_000);
  expect(yellow[0]! - started).toBeLessThan(6_500);
});
