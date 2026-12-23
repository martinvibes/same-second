// A round between two real pages, and a room as full as it gets on a narrow phone.
import { type Browser, expect, type Page, test } from "@playwright/test";
import { elsewhere } from "./backend.ts";

test.skip(elsewhere, "needs a server on this computer");

const PHONE = {
  viewport: { width: 360, height: 740 },
  isMobile: true,
  hasTouch: true,
  userAgent: "Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/140 Mobile Safari/537.36",
};

async function open(browser: Browser, address: string, device = {}): Promise<Page> {
  const page = await (await browser.newContext(device)).newPage();
  await page.goto(address);
  return page;
}

async function make(browser: Browser): Promise<Page> {
  const page = await open(browser, "/new?sample=1");
  await page.getByLabel("Pickup").fill("Test Road");
  await page.getByLabel("Drop-off").fill("Test Airport");
  await page.getByLabel("Ride type").fill("Comfort");
  await page.getByLabel("Your nickname").fill("Name one");
  await page.getByRole("button", { name: "Make the room" }).click();
  await page.waitForURL(/\/r\/\d{4}$/);
  return page;
}

async function join(browser: Browser, address: string, nickname: string): Promise<Page> {
  const page = await open(browser, address, PHONE);
  await page.getByLabel("Your nickname").fill(nickname);
  await page.getByRole("button", { name: "Join" }).click();
  await page.getByText("Waiting for Name one to start.").waitFor();
  return page;
}

const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

test("a screenshot sent from a phone reaches the room, and a reload keeps its place", async ({ browser }) => {
  const host = await make(browser);
  const guest = await join(browser, host.url(), "Name two");
  await host.getByRole("button", { name: "Start the countdown" }).click();
  await guest.getByRole("button", { name: "Choose your screenshot" }).waitFor();

  const buffer = await host.screenshot();
  await guest.getByLabel("Your screenshot").setInputFiles({ name: "price.png", mimeType: "image/png", buffer });
  const person = host.getByRole("listitem").filter({ hasText: "Name two" });
  await expect(person).toContainText("sent");
  await expect(guest.getByRole("button", { name: "Choose your screenshot" })).toHaveCount(0);
  await guest.reload();
  await expect(guest.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(guest.getByRole("button", { name: "Choose your screenshot" })).toHaveCount(0);
});

test("12 people with long names fit a phone 360 wide, in the lobby and after GO", async ({ browser }) => {
  test.slow(); // twelve pages
  const host = await make(browser);
  const guests: Page[] = [];
  for (let i = 2; i <= 12; i++) guests.push(await join(browser, host.url(), `${"W".repeat(18)}${i}`));
  const phone = guests[0]!;
  await expect(phone.getByRole("listitem")).toHaveCount(12);
  expect(await sideways(phone)).toBe(0);

  await host.getByRole("button", { name: "Start the countdown" }).click();
  await phone.getByRole("button", { name: "Choose your screenshot" }).waitFor();
  await expect(phone.getByRole("listitem")).toHaveCount(12);
  expect(await sideways(phone)).toBe(0);
  await expect(phone.getByRole("button", { name: "Choose your screenshot" })).toBeInViewport({ ratio: 1 });
});
