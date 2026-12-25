// A whole round as two people play it: a laptop and a phone, each with its own browser storage,
// against a running backend. Prices are typed by the test. The room is a real one on that backend.
import { expect, type Page } from "@playwright/test";
import { join, look, moment, needsBackend, noteMoments, openRoom, people, test, typePrice } from "./play";

needsBackend();
test.setTimeout(60_000);

const LAPTOP = { price: "₦9,800", written: /(?<![\da-z.])(9,?800|980000)(?![\da-z])/ };
const PHONE = { price: "₦8,450", written: /(?<![\da-z.])(8,?450|845000)(?![\da-z])/ };

/** Everything the server sends this page. `mentions` finds a price in it, but not its digits inside a time or an id. */
function listen(page: Page) {
  const heard: string[] = [];
  // Written out again, so that no letter is hidden behind an escape such as \u20a6.
  page.on("websocket", socket => socket.on("framereceived", ({ payload }) =>
    heard.push(JSON.stringify(JSON.parse(String(payload))))));
  return { mentions: (price: RegExp) => heard.filter(message => price.test(message)) };
}

test("two devices play a round, and neither gets the other's price until both are locked in", async ({ browser }) => {
  const { laptop, phone } = await people(browser);
  const errors: string[] = [];
  for (const page of [laptop, phone]) page.on("pageerror", error => errors.push(String(error)));
  const heard = { laptop: listen(laptop), phone: listen(phone) };
  await Promise.all([laptop, phone].map(noteMoments));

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

  // GO reaches both within a quarter of a second of each other.
  const apart = async (what: "go" | "flip") => Math.abs(await moment(laptop, what) - await moment(phone, what));
  expect(await apart("go"), "ms between the two at GO").toBeLessThan(250);
  await look(laptop, "5-go-laptop");
  await look(phone, "5-go-phone");

  await typePrice(laptop, LAPTOP.price);
  await expect(laptop.getByRole("heading", { name: /Locked in/ })).toBeVisible();
  await look(laptop, "6-locked-laptop");
  // The laptop's price is in, and the phone has been told nothing about it.
  await expect(phone.getByText("locked in")).toBeVisible();
  expect(heard.phone.mentions(LAPTOP.written)).toEqual([]);
  expect(await phone.content()).not.toContain("9,800");

  await typePrice(phone, PHONE.price);
  expect(await apart("flip"), "ms between the two flips").toBeLessThan(250);

  for (const page of [laptop, phone]) {
    await expect(page.getByText("₦9,800").first()).toBeVisible();
    await expect(page.getByText("₦8,450").first()).toBeVisible();
    await expect(page.locator(".card.lowest")).toContainText("₦8,450");
  }
  // Now each has been told the other's, which shows we would have seen it.
  expect(heard.phone.mentions(LAPTOP.written)).not.toEqual([]);
  expect(heard.laptop.mentions(PHONE.written)).not.toEqual([]);
  await laptop.waitForTimeout(1_500); // the flip itself
  await look(laptop, "7-reveal-laptop");
  await look(phone, "7-reveal-phone");
  // The widest count there could be on the way to the saving keeps to one line, in the amount's own place.
  for (const page of [laptop, phone]) {
    expect(await page.locator(".amount").evaluate((amount: HTMLElement) => {
      amount.dataset.count = amount.textContent!.replace(/\d/g, "8");
      const over = Math.max(amount.scrollWidth - amount.clientWidth, amount.scrollHeight - amount.clientHeight);
      delete amount.dataset.count;
      return over;
    }), "px outside its place").toBeLessThan(3); // a second line would be about 58
  }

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
