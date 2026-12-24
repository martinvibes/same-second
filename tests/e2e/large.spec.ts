// Text at twice its size on a narrow phone, as people set it who can't read small letters: nothing
// scrolls sideways and no word is cut off.
import { expect, type Browser, type Page } from "@playwright/test";
import { join, look, needsBackend, openRoom, test } from "./play";

async function narrow(browser: Browser) {
  const page = await (await browser.newContext({ viewport: { width: 360, height: 740 }, reducedMotion: "reduce" })).newPage();
  await page.addInitScript(() => addEventListener("DOMContentLoaded", () => {
    const style = document.createElement("style");
    style.textContent = "html { font-size: 200% !important; }";
    document.head.append(style);
  }));
  return page;
}

/** Every word, field and picture that is partly outside the page or outside something that hides what doesn't fit. */
const cut = (page: Page) => page.evaluate(() => {
  const bad: string[] = [];
  const edge = document.documentElement.clientWidth + 1;
  const check = (rect: DOMRect, at: Element, what: string) => {
    if (rect.width < 2 || rect.height < 2 || at.closest(".unseen, .spoken, [hidden]")) return;
    let [left, right] = [0, edge];
    for (let box: Element | null = at; box && box !== document.body; box = box.parentElement) {
      if (getComputedStyle(box).overflowX === "visible") continue;
      const inside = box.getBoundingClientRect();
      [left, right] = [Math.max(left, inside.left), Math.min(right, inside.right + 1)];
    }
    if (rect.left < left - 1 || rect.right > right) bad.push(`${what} (${Math.round(rect.left)} to ${Math.round(rect.right)})`);
  };
  const words = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (words.nextNode()) {
    const text = words.currentNode;
    if (!text.textContent!.trim() || !text.parentElement!.checkVisibility()) continue;
    const range = document.createRange();
    range.selectNodeContents(text);
    for (const rect of range.getClientRects()) check(rect, text.parentElement!, text.textContent!.trim().slice(0, 40));
  }
  for (const box of document.querySelectorAll("button, input:not([type=file]), select, svg")) {
    if (box.checkVisibility()) check(box.getBoundingClientRect(), box, box.outerHTML.slice(0, 80));
  }
  return bad;
});

/** Words and buttons that lie on the phones of the ring, which is drawn on a canvas under them. */
const onRing = (page: Page) => page.evaluate(() => {
  const ring = document.querySelector<HTMLCanvasElement>("canvas.ring");
  if (!ring) return ["there is no ring"];
  const at = ring.getBoundingClientRect();
  const scale = ring.width / at.width;
  const drawn = (rect: DOMRect) => {
    const [x, y] = [(rect.left - at.left) * scale, (rect.top - at.top) * scale];
    if (rect.width < 2 || x + rect.width * scale < 0 || y + rect.height * scale < 0 || x > ring.width || y > ring.height) return false;
    const { data } = ring.getContext("2d")!.getImageData(x, y, rect.width * scale, rect.height * scale);
    return data.some((value, i) => i % 4 === 3 && value > 60); // the faint ones count too, their ghosts don't
  };
  const bad: string[] = [];
  const words = document.createTreeWalker(ring.closest("main")!, NodeFilter.SHOW_TEXT);
  while (words.nextNode()) {
    const text = words.currentNode;
    if (!text.textContent!.trim() || text.parentElement!.closest(".unseen")) continue;
    const range = document.createRange();
    range.selectNodeContents(text);
    if ([...range.getClientRects()].some(drawn)) bad.push(text.textContent!.trim().slice(0, 40));
  }
  for (const button of ring.closest("main")!.querySelectorAll("a.button, .send button, button svg")) {
    if (drawn(button.getBoundingClientRect())) bad.push(button.outerHTML.slice(0, 80));
  }
  return bad;
});

async function fits(page: Page, name: string) {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/large-${name}.png`, fullPage: true });
  expect(await cut(page), name).toEqual([]);
  await look(page, `large-${name}-top`);
}

for (const path of ["/", "/new", "/solo", "/proof"]) {
  test(`${path} with text at 200%`, async ({ browser }) => {
    const page = await narrow(browser);
    await page.goto(path);
    await page.getByRole("heading", { level: 1 }).first().waitFor();
    await page.waitForTimeout(800); // for the fields that wait a moment for the list of hotels
    await fits(page, path.slice(1) || "home");
    if (path === "/") expect(await onRing(page)).toEqual([]);
  });
}

const SIZES = [[1280, 800], [1440, 900], [768, 1024], [390, 844], [360, 740], [320, 568]] as const;
for (const [width, height] of SIZES) {
  test(`nothing on the home page lies on the ring, at ${width} x ${height}`, async ({ browser }) => {
    const page = await (await browser.newContext({ viewport: { width, height } })).newPage();
    await page.goto("/");
    await page.getByRole("button", { name: "Pause the animation" }).click();
    await look(page, `home-${width}`);
    expect(await onRing(page)).toEqual([]);
  });
}

test("the code and the ring with text at 200%", async ({ browser }) => {
  needsBackend();
  test.setTimeout(60_000);
  const [host, guest] = [await narrow(browser), await narrow(browser)];
  await guest.goto(await openRoom(host));
  await join(guest);
  await expect(host.getByRole("button", { name: "Start the countdown" })).toBeEnabled();
  await fits(host, "lobby");
  await host.getByRole("button", { name: "Start the countdown" }).click();
  await host.getByRole("timer").waitFor();
  await fits(host, "countdown");
  expect(await onRing(host)).toEqual([]);
  await host.getByRole("button", { name: "Choose your screenshot" }).waitFor({ timeout: 15_000 });
  await fits(host, "go");
  expect(await onRing(host)).toEqual([]);
});
