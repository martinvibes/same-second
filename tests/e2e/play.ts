// Two people in a room, for the browser tests: a laptop and a phone, each with its own browser storage.
import { devices, expect, test as base, type Browser, type Page } from "@playwright/test";

/** Closes every device a test opened. Playwright doesn't, and open rooms would slow the tests after it. */
export const test = base.extend<{ devicesClosed: void }>({
  devicesClosed: [async ({ browser }, use) => {
    await use();
    await Promise.all(browser.contexts().map(device => device.close()));
  }, { auto: true }],
});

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

export async function join(phone: Page, name = "Phone") {
  await phone.getByLabel("Your nickname").fill(name);
  await phone.getByRole("button", { name: "Join" }).click();
}

export async function typePrice(page: Page, price: string) {
  await page.getByRole("button", { name: "Type the price instead" }).click({ timeout: 15_000 });
  await page.getByLabel("Price, as you see it").fill(price);
  await page.getByRole("radio", { name: /as the (room|round) asked/ }).check();
  await page.getByRole("button", { name: "Lock it in" }).click();
}

/** Gives this page made-up answers to some of its questions, for what an empty backend has nothing to show of. */
export async function answer(page: Page, answers: Record<string, unknown>) {
  const names: Record<number, string> = {};
  await page.routeWebSocket(/\/api\/.*sync$/, socket => {
    const server = socket.connectToServer();
    socket.onMessage(message => {
      for (const asked of JSON.parse(String(message)).modifications ?? []) {
        if (asked.type === "Add") names[asked.queryId] = asked.udfPath.replace(".js", "");
      }
      server.send(message);
    });
    server.onMessage(message => {
      const sent = JSON.parse(String(message));
      if (sent.type !== "Transition") return socket.send(message);
      for (const told of sent.modifications) {
        const name = names[told.queryId]!;
        if (told.type === "QueryUpdated" && name in answers) told.value = answers[name];
      }
      socket.send(JSON.stringify(sent));
    });
  });
}

/** From now on the page itself notes when its screen first turns yellow (GO), and when the cards first flip.
 *  Timed from out here, a busy computer would add delays of its own. */
export const noteMoments = (page: Page) => page.addInitScript(() => {
  const at: Record<string, number> = (window as any).at = {};
  new MutationObserver(() => {
    for (const [what, shown] of [["go", ".scene.now"], ["flip", ".cards.turned"]] as const) {
      if (document.querySelector(shown)) at[what] ??= performance.timeOrigin + performance.now();
    }
  }).observe(document, { childList: true, subtree: true, attributeFilter: ["class"] });
});

/** When it happened on this page. Waits for it, and doesn't look at the page's own clock. */
export const moment = async (page: Page, what: "go" | "flip"): Promise<number> =>
  (await page.waitForFunction((key) => (window as any).at[key], what, { timeout: 10_000 })).jsonValue();

/** Nothing is pushed out sideways. With SHOTS set, also saves what it looks like. */
export async function look(page: Page, name: string) {
  // Not innerWidth: on a phone that grows to fit whatever is too wide.
  expect(await page.evaluate(() => document.documentElement.scrollWidth), name).toBeLessThanOrEqual(page.viewportSize()!.width);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
}
