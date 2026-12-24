// Text at twice its size on a narrow phone, as people set it who can't read small letters: nothing
// scrolls sideways and no word is cut off.
import { expect, type Browser, type Page } from "@playwright/test";
import { PHONES } from "../../src/ring/beat";
import { layOut } from "../../src/ring/geometry";
import { answer, join, look, needsBackend, openRoom, test } from "./play";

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

/** Words and buttons that a phone of the ring touches or nearly touches. Any of them can have the lowest price and
 *  step inwards, and which ones do changes every ten seconds, so here they all do. */
async function onRing(page: Page) {
  const seen = await page.evaluate(() => {
    const at = document.querySelector("canvas.ring")!.getBoundingClientRect();
    const things: { what: string; left: number; right: number; top: number; bottom: number }[] = [];
    const note = (what: string, rect: DOMRect) => {
      if (rect.width < 2) return;
      const [left, top] = [rect.left - at.left, rect.top - at.top];
      things.push({ what, left, top, right: left + rect.width, bottom: top + rect.height });
    };
    const stage = document.querySelector("canvas.ring")!.closest("main")!;
    const words = document.createTreeWalker(stage, NodeFilter.SHOW_TEXT);
    while (words.nextNode()) {
      const text = words.currentNode;
      if (!text.textContent!.trim() || text.parentElement!.closest(".unseen")) continue;
      const range = document.createRange();
      range.selectNodeContents(text);
      for (const rect of range.getClientRects()) note(text.textContent!.trim().slice(0, 40), rect);
    }
    for (const button of stage.querySelectorAll("a.button, button svg")) {
      note(button.outerHTML.slice(0, 80), button.getBoundingClientRect());
    }
    return { width: at.width, height: at.height, things };
  });
  const { spots, size, step } = layOut(seen.width, seen.height, PHONES);
  const points = spots.flatMap(({ x, y, angle }) => [-2, -1, 0, 1, 2].flatMap(across => [-2, -1, 0, 1, 2].map(along => {
    const [a, b] = [(across / 4) * size.width, (along / 4) * size.length + step];
    return { x: x - a * Math.sin(angle) + b * Math.cos(angle), y: y + a * Math.cos(angle) + b * Math.sin(angle) };
  })));
  const near = 4;
  const touched = seen.things.filter(thing => points.some(({ x, y }) =>
    x > thing.left - near && x < thing.right + near && y > thing.top - near && y < thing.bottom + near));
  return [...new Set(touched.map(thing => thing.what))];
}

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

// Made up, and only for this test. The page shows a real round that its players let us keep.
const RECORDING = {
  appName: "Uber", option: "UberX", date: "2031-02-03", revealMs: 41_000, leftOut: 0,
  prices: [["Laptop", 710000], ["Phone 1", 590000], ["Phone 2", 650000]].map(([name, amountMinor], i) =>
    ({ name, amountMinor, lockedMs: 21_000 + i * 9_000, lowest: i === 1 })),
  verdict: { kind: "different", currency: "NGN", gapMinor: 120000, gapPct: 20.3 },
};

for (const [width, height] of [SIZES[0], SIZES[3]]) {
  test(`a recorded round leaves the headline its size and stays on the first screen, at ${width} x ${height}`, async ({ browser }) => {
    needsBackend();
    const open = async (recording: object | null) => {
      const page = await (await browser.newContext({ viewport: { width, height }, isMobile: width < 500 })).newPage();
      await answer(page, { "recordings:current": recording });
      await page.goto("/");
      return page;
    };
    const size = (page: Page) => page.getByRole("heading", { level: 1 }).evaluate(h => getComputedStyle(h).fontSize);
    const plain = await size(await open(null));
    const page = await open(RECORDING);
    await expect(page.locator(".replay .turned")).toBeVisible({ timeout: 10_000 });
    await look(page, `home-recording-${width}`);
    expect(await size(page)).toBe(plain);
    for (const thing of [page.locator(".replay"), page.getByRole("link", { name: "Start a round" })]) {
      await expect(thing).toBeInViewport({ ratio: 1 });
    }
    await expect(page.getByText(/Open this page on your phone/)).toHaveCount(0);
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
