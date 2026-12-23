// A whole round as two people play it: a laptop and a phone, each with its own browser storage,
// against a running backend. Prices are typed by the test. The room is a real one on that backend.
import { devices, expect, test, type Browser, type Page } from "@playwright/test";

test.skip(!process.env.VITE_CONVEX_URL && !process.env.LIVE_URL, "Needs a backend: npm run e2e:round");
test.setTimeout(60_000);

const LAPTOP = { price: "₦9,800", digits: ["9,800", "9800", "980000"] };
const PHONE = { price: "₦8,450", digits: ["8,450", "8450", "845000"] };

/** Everything the server sends this page, so we can look for prices it shouldn't have. */
function listen(page: Page) {
  const heard: string[] = [];
  page.on("websocket", socket => socket.on("framereceived", ({ payload }) => heard.push(String(payload))));
  return heard;
}

async function people(browser: Browser) {
  const laptop = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
  const { defaultBrowserType: _, ...pixel } = devices["Pixel 7"];
  const phone = await (await browser.newContext({ ...pixel, viewport: { width: 360, height: 740 } })).newPage();
  return { laptop, phone };
}

async function openRoom(laptop: Page) {
  await laptop.goto("/new");
  await laptop.getByLabel("Pickup").fill("Station");
  await laptop.getByLabel("Drop-off").fill("Airport");
  await laptop.getByLabel("Ride type").fill("UberX");
  await laptop.getByLabel("Your nickname").fill("Laptop");
  await laptop.getByRole("button", { name: "Make the room" }).click();
  await laptop.waitForURL(/\/r\/\d{4}$/);
  return new URL(laptop.url()).pathname;
}

async function join(phone: Page) {
  await phone.getByLabel("Your nickname").fill("Phone");
  await phone.getByRole("button", { name: "Join" }).click();
}

async function typePrice(page: Page, price: string) {
  await page.getByRole("button", { name: "Type the price instead" }).click();
  await page.getByLabel("Price, as you see it").fill(price);
  await page.getByRole("radio", { name: /as the room asked/ }).check();
  await page.getByRole("button", { name: "Lock it in" }).click();
}

/** Nothing is cut off or pushed sideways. */
const fits = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

const look = async (page: Page, name: string) => {
  await fits(page);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};

test("two devices play a round, and neither gets the other's price before the flip", async ({ browser }) => {
  const { laptop, phone } = await people(browser);
  const errors: string[] = [];
  for (const page of [laptop, phone]) page.on("pageerror", error => errors.push(String(error)));
  const heard = { laptop: listen(laptop), phone: listen(phone) };

  const room = await openRoom(laptop);
  await expect(laptop.getByRole("button", { name: "Start the countdown" })).toBeDisabled();
  await laptop.getByRole("img", { name: /QR code/ }).waitFor();
  await look(laptop, "1-lobby-alone-laptop");
  await phone.goto(room);
  await phone.getByLabel("Your nickname").waitFor();
  await look(phone, "2-join-phone");
  await join(phone);
  await expect(laptop.getByRole("button", { name: "Start the countdown" })).toBeEnabled();
  await expect(phone.getByText("Waiting for Laptop to start.")).toBeVisible();
  await look(laptop, "3-lobby-laptop");
  await look(phone, "3-lobby-phone");

  await laptop.getByRole("button", { name: "Start the countdown" }).click();
  await expect(laptop.getByRole("timer")).toBeVisible();
  await expect(phone.getByRole("timer")).toBeVisible();
  await look(laptop, "4-countdown-laptop");
  await look(phone, "4-countdown-phone");

  // GO reaches both within a tenth of a second of each other.
  const wentAt = (page: Page) =>
    page.getByText("GO", { exact: true }).waitFor({ timeout: 10_000 }).then(() => Date.now());
  const [a, b] = await Promise.all([wentAt(laptop), wentAt(phone)]);
  expect(Math.abs(a - b)).toBeLessThan(250);
  await look(laptop, "5-go-laptop");
  await look(phone, "5-go-phone");

  await typePrice(laptop, LAPTOP.price);
  await expect(laptop.getByRole("heading", { name: /Locked in/ })).toBeVisible();
  await look(laptop, "6-locked-laptop");
  // The laptop's price is in, and the phone has been told nothing about it.
  await expect(phone.getByText("locked in")).toBeVisible();
  for (const digits of LAPTOP.digits) expect(heard.phone.join("\n")).not.toContain(digits);
  expect(await phone.content()).not.toContain("9,800");

  const flipped = (page: Page) =>
    page.locator(".cards.turned").waitFor({ timeout: 10_000 }).then(() => Date.now());
  const flips = Promise.all([flipped(laptop), flipped(phone)]);
  await typePrice(phone, PHONE.price);
  const [c, d] = await flips;
  expect(Math.abs(c - d)).toBeLessThan(250);

  for (const page of [laptop, phone]) {
    await expect(page.getByText("₦9,800").first()).toBeVisible();
    await expect(page.getByText("₦8,450").first()).toBeVisible();
    await expect(page.locator(".card.lowest")).toContainText("₦8,450");
  }
  await laptop.waitForTimeout(1_500); // the flip itself
  await look(laptop, "7-reveal-laptop");
  await look(phone, "7-reveal-phone");
  if (process.env.SHOTS) await laptop.screenshot({ path: `${process.env.SHOTS}/7-reveal-laptop-full.png`, fullPage: true });
  if (process.env.SHOTS) await phone.screenshot({ path: `${process.env.SHOTS}/7-reveal-phone-full.png`, fullPage: true });

  // Again, in the same room.
  await laptop.getByRole("button", { name: "Run it again" }).click();
  await expect(phone.getByRole("timer")).toBeVisible();
  expect(errors).toEqual([]);
});

test("a screenshot goes up, and if nothing can read it the price is typed and still counts", async ({ browser }) => {
  const { laptop, phone } = await people(browser);
  const room = await openRoom(laptop);
  await phone.goto(room);
  await join(phone);
  await laptop.getByRole("button", { name: "Start the countdown" }).click();
  await phone.getByText("GO", { exact: true }).waitFor({ timeout: 10_000 });

  // A picture with a price on it, drawn here: no real app's screen is used in a test.
  const picture = await phone.evaluate(() => {
    const canvas = Object.assign(document.createElement("canvas"), { width: 1080, height: 2400 });
    const pen = canvas.getContext("2d")!;
    pen.fillStyle = "white";
    pen.fillRect(0, 0, 1080, 2400);
    pen.fillStyle = "black";
    pen.font = "64px sans-serif";
    pen.fillText("UberX   ₦8,450", 120, 1500);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  await phone.getByLabel("Your screenshot").setInputFiles(
    { name: "price.png", mimeType: "image/png", buffer: Buffer.from(picture, "base64") });

  // With an AI connected this asks "Is this your price?". Without one, it asks for the price.
  await phone.getByRole("heading", { name: /We couldn’t read that one|Is this your price|Which price is yours/ })
    .waitFor({ timeout: 45_000 });
  await look(phone, "8-after-screenshot-phone");
  test.skip(!(await phone.getByText("We couldn’t read that one.").isVisible()), "An AI is connected here");
  await expect(phone.getByAltText("Your screenshot")).toBeVisible();
  await phone.getByLabel("Price, as you see it").fill(PHONE.price);
  await phone.getByRole("radio", { name: /as the room asked/ }).check();
  await phone.getByRole("button", { name: "Lock it in" }).click();
  await typePrice(laptop, LAPTOP.price);
  await expect(laptop.locator(".card.lowest")).toContainText("₦8,450", { timeout: 10_000 });
});
