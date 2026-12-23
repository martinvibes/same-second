// Every screen at laptop and phone size: no serious axe problem (which includes text contrast of
// 4.5 to 1), no sideways scrolling, and a whole round by keyboard alone.
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { join, look, needsBackend, openRoom, people, typePrice } from "./play";

async function check(page: Page, name: string) {
  await look(page, `a11y-${name}`);
  const { violations } = await new AxeBuilder({ page }).analyze();
  const bad = violations.filter(({ impact }) => impact === "serious" || impact === "critical");
  expect(bad.map(v => `${name}: ${v.id}: ${v.nodes.map(n => n.html.slice(0, 160)).join(" | ")}`)).toEqual([]);
}

const SIZES = { laptop: { width: 1280, height: 800 }, phone: { width: 360, height: 740 } };
const PAGES = ["/", "/new", "/proof", "/rounds", "/privacy", "/solo", "/r/abcd", "/nowhere"];

for (const [size, viewport] of Object.entries(SIZES)) {
  for (const path of PAGES) {
    test(`${path} on a ${size}`, async ({ browser }) => {
      const page = await (await browser.newContext({ viewport, reducedMotion: "reduce" })).newPage();
      await page.goto(path);
      await page.getByRole("heading", { level: 1 }).first().waitFor();
      await check(page, `${path.slice(1) || "home"}-${size}`);
    });
  }
}

test("every screen of a round", async ({ browser }) => {
  needsBackend();
  test.setTimeout(60_000);
  const { laptop, phone } = await people(browser);
  const both = (name: string) => Promise.all([check(laptop, `${name}-laptop`), check(phone, `${name}-phone`)]);
  const room = await openRoom(laptop);
  await phone.goto(room);
  await phone.getByLabel("Your nickname").waitFor();
  await check(phone, "join-phone");
  await join(phone);
  await expect(laptop.getByRole("button", { name: "Start the countdown" })).toBeEnabled();
  await both("lobby");
  await laptop.getByRole("button", { name: "Start the countdown" }).click();
  await Promise.all([laptop, phone].map(page => page.getByRole("timer").waitFor()));
  await both("countdown");
  await Promise.all([laptop, phone].map(page => page.getByText("GO", { exact: true }).waitFor({ timeout: 10_000 })));
  await both("go");
  await phone.getByRole("button", { name: "Type the price instead" }).click();
  await check(phone, "typing-phone");
  await phone.getByRole("button", { name: "Back" }).click();
  await typePrice(laptop, "$9.80");
  // A dollar sign alone doesn't say which dollars.
  await expect(laptop.getByRole("alert")).toBeVisible();
  await check(laptop, "typing-refused-laptop");
  await laptop.getByLabel("Price, as you see it").fill("₦9,800");
  await laptop.getByRole("button", { name: "Lock it in" }).click();
  await laptop.getByRole("heading", { name: /Locked in/ }).waitFor();
  await check(laptop, "locked-laptop");
  await typePrice(phone, "₦8,450");
  await Promise.all([laptop, phone].map(page => page.locator(".cards.turned").waitFor({ timeout: 10_000 })));
  await laptop.waitForTimeout(1_500);
  await both("reveal");
});

/** Tab until the focus is on it, as someone without a mouse would. */
async function tabTo(page: Page, name: string | RegExp) {
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press("Tab");
    const at = page.locator(":focus");
    if (!(await at.count())) continue;
    const label = await at.evaluate(e =>
      ((e as HTMLInputElement).labels?.[0]?.textContent ?? e.getAttribute("aria-label") ?? e.textContent ?? "").trim());
    if (typeof name === "string" ? label === name : name.test(label)) return;
  }
  throw new Error(`Tab never reached ${name}`);
}

test("a whole round by keyboard alone", async ({ browser }) => {
  needsBackend();
  test.setTimeout(60_000);
  const { laptop, phone } = await people(browser);
  await laptop.goto("/new");
  await laptop.getByLabel("Pickup").waitFor();
  for (const [field, text] of [["Pickup", "Station"], ["Drop-off", "Airport"], ["Ride type", "UberX"], ["Your nickname", "Keys"]]) {
    await tabTo(laptop, field!);
    await laptop.keyboard.type(text!);
  }
  await laptop.keyboard.press("Enter");
  await laptop.waitForURL(/\/r\/\d{4}$/);
  await phone.goto(new URL(laptop.url()).pathname);
  await join(phone);
  await expect(laptop.getByRole("button", { name: "Start the countdown" })).toBeEnabled();
  await tabTo(laptop, "Start the countdown");
  await laptop.keyboard.press("Enter");
  await laptop.getByText("GO", { exact: true }).waitFor({ timeout: 10_000 });
  await tabTo(laptop, "Type the price instead");
  await laptop.keyboard.press("Enter");
  await tabTo(laptop, "Price, as you see it");
  await laptop.keyboard.type("₦9,800");
  await tabTo(laptop, /as the room asked/);
  await laptop.keyboard.press("Space");
  await laptop.keyboard.press("Enter");
  await laptop.getByRole("heading", { name: /Locked in/ }).waitFor();
  await typePrice(phone, "₦8,450");
  await laptop.locator(".cards.turned").waitFor({ timeout: 10_000 });
  await tabTo(laptop, "Run it again");
  await laptop.keyboard.press("Enter");
  await expect(laptop.getByRole("timer")).toBeVisible();
});
