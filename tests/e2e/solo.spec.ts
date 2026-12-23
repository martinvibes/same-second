// One person with two devices, from /solo to the reveal, against a running backend. The hotel is made
// up and its page is never opened. The prices are typed by the test.
import { expect, type Page } from "@playwright/test";
import { join, look, needsBackend, people, test, typePrice } from "./play";

/** What a phone's camera would read off the screen, or null in a Chrome that can't read QR codes. */
const scan = (page: Page) => page.evaluate(async () => {
  type Detector = new (options: { formats: string[] }) => { detect: (from: ImageBitmapSource) => Promise<{ rawValue: string }[]> };
  const { BarcodeDetector } = window as unknown as { BarcodeDetector?: Detector };
  if (!BarcodeDetector) return null;
  const drawn = document.querySelector("svg.qr")!;
  const picture = new Image(400, 400);
  picture.src = `data:image/svg+xml,${encodeURIComponent(new XMLSerializer().serializeToString(drawn))}`;
  await picture.decode();
  const canvas = Object.assign(document.createElement("canvas"), { width: 400, height: 400 });
  const pen = canvas.getContext("2d")!;
  pen.fillStyle = "white";
  pen.fillRect(0, 0, 400, 400);
  pen.drawImage(picture, 0, 0, 400, 400);
  const [found] = await new BarcodeDetector({ formats: ["qr_code"] }).detect(canvas);
  return found?.rawValue ?? "nothing";
});

test("a laptop and its owner's phone play a round, and hear plainly that the prices are the same", async ({ browser }) => {
  needsBackend();
  test.setTimeout(60_000);
  const { laptop, phone } = await people(browser);
  const errors: string[] = [];
  for (const page of [laptop, phone]) page.on("pageerror", error => errors.push(String(error)));

  await laptop.goto("/solo?sample=1"); // so a deployed site doesn't count it
  await expect(laptop.getByRole("heading", { level: 1 })).toHaveText("You’re already two shoppers: this laptop and your phone.");
  await expect(laptop.getByText("The room shows a QR code for your phone.")).toBeVisible();
  await look(laptop, "solo-1-laptop");
  const link = laptop.getByLabel("Link to the hotel’s page");
  await link.fill("https://www.booking.com/hotel/xx/made-up-for-a-test.html");
  await laptop.getByLabel("Hotel", { exact: true }).fill("Made-up Test Hotel");
  await laptop.getByLabel("Room", { exact: true }).fill("Double room");
  const night = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
  await laptop.getByLabel("Check-in").fill(night(30));
  await laptop.getByLabel("Check-out").fill(night(31));
  await laptop.getByLabel("Your nickname").fill("Laptop");
  await expect(link).toHaveValue(/made-up-for-a-test/); // the list of hotels may have come in meanwhile
  await laptop.getByRole("button", { name: "Make the room" }).click();
  await laptop.waitForURL(/\/r\/\d{4}$/);

  // The room keeps the page's word: there is a QR code, and it leads a phone to this room.
  await expect(laptop.getByRole("img", { name: /QR code/ })).toBeVisible();
  const scanned = await scan(laptop);
  if (scanned !== null) expect(scanned).toBe(laptop.url());
  await look(laptop, "solo-2-room-laptop");
  await phone.goto(scanned ?? laptop.url());
  await join(phone);

  await laptop.getByRole("button", { name: "Start the countdown" }).click();
  await Promise.all([laptop, phone].map(page => page.getByText("GO", { exact: true }).waitFor({ timeout: 10_000 })));
  await typePrice(laptop, "US$120");
  await typePrice(phone, "US$120");
  await Promise.all([laptop, phone].map(page => page.locator(".cards.turned").waitFor({ timeout: 10_000 })));
  await expect(laptop.getByRole("heading", { level: 1 })).toHaveText(/^Same price on both this time\.\s*$/);
  await expect(phone.getByRole("heading", { level: 1 })).toHaveText(/^Everyone got the same price\.\s*$/);
  await laptop.waitForTimeout(1_500); // the flip itself
  await look(laptop, "solo-3-reveal-laptop");
  await look(phone, "solo-3-reveal-phone");

  await laptop.getByRole("link", { name: "Try another hotel" }).click();
  await expect(laptop.getByRole("button", { name: "Make the room" })).toBeVisible();
  await expect(laptop).toHaveURL(/\/solo$/);
  expect(errors).toEqual([]);
});
