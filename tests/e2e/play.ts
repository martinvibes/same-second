// Two people in a room, for the browser tests: a laptop and a phone, each with its own browser storage.
import { devices, expect, test, type Browser, type Page } from "@playwright/test";

/** The tests that play a round need a backend: a local one, or a deployed site. */
export const needsBackend = () =>
  test.skip(!process.env.VITE_CONVEX_URL && !process.env.LIVE_URL, "Needs a backend: set VITE_CONVEX_URL or LIVE_URL.");

export async function people(browser: Browser) {
  const laptop = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
  const { defaultBrowserType: _, ...pixel } = devices["Pixel 7"];
  const phone = await (await browser.newContext({ ...pixel, viewport: { width: 360, height: 740 } })).newPage();
  return { laptop, phone };
}

export async function openRoom(laptop: Page) {
  await laptop.goto("/new");
  await laptop.getByLabel("Pickup").fill("Station");
  await laptop.getByLabel("Drop-off").fill("Airport");
  await laptop.getByLabel("Ride type").fill("UberX");
  await laptop.getByLabel("Your nickname").fill("Laptop");
  await laptop.getByRole("button", { name: "Make the room" }).click();
  await laptop.waitForURL(/\/r\/\d{4}$/);
  return new URL(laptop.url()).pathname;
}

export async function join(phone: Page) {
  await phone.getByLabel("Your nickname").fill("Phone");
  await phone.getByRole("button", { name: "Join" }).click();
}

export async function typePrice(page: Page, price: string) {
  await page.getByRole("button", { name: "Type the price instead" }).click();
  await page.getByLabel("Price, as you see it").fill(price);
  await page.getByRole("radio", { name: /as the (room|round) asked/ }).check();
  await page.getByRole("button", { name: "Lock it in" }).click();
}

/** Nothing is pushed out sideways. With SHOTS set, also saves what it looks like. */
export async function look(page: Page, name: string) {
  // Not innerWidth: on a phone that grows to fit whatever is too wide.
  expect(await page.evaluate(() => document.documentElement.scrollWidth), name).toBeLessThanOrEqual(page.viewportSize()!.width);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
}
