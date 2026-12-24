// Three people and one round: what the first to finish is told, what someone who comes too late sees,
// and how the host goes on without someone who has left.
import { expect } from "@playwright/test";
import { join, look, needsBackend, openRoom, people, test, typePrice } from "./play";

needsBackend();
test.setTimeout(90_000);

test("late arrivals wait for the next round, and the host goes on without whoever has left", async ({ browser }) => {
  const { laptop, phone } = await people(browser);
  await phone.setViewportSize({ width: 390, height: 844 });
  const third = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  const room = await openRoom(laptop);
  await phone.goto(room);
  await join(phone);
  await laptop.getByRole("button", { name: "Start the countdown" }).click();

  // GO says what to look up, and everything needed is on the screen at once.
  const choose = phone.getByRole("button", { name: "Choose your screenshot" });
  await choose.waitFor({ timeout: 15_000 });
  const needed = [choose, phone.getByText("UberX from Station to Airport"), phone.getByText(/^Open Uber, enter this route/),
    phone.getByText("seconds left"), ...["Laptop", "Phone"].map(name => phone.getByRole("listitem").filter({ hasText: name }))];
  for (const thing of needed) await expect(thing).toBeInViewport({ ratio: 1 });

  await third.goto(room);
  await join(third, "Third");
  await expect(third.getByRole("heading", { level: 1 })).toHaveText("This round started before you joined. You’re in the next one.");

  await typePrice(phone, "₦8,450");
  const left = phone.getByText(/^Laptop has \d+ seconds left\.$/);
  await expect(left).toBeVisible();
  const first = await left.textContent();
  await expect(left).not.toHaveText(first!); // it counts
  await look(phone, "between-1-locked-phone");
  await typePrice(laptop, "₦9,800");

  const again = laptop.getByRole("button", { name: "Run it again" });
  await expect(again).toBeEnabled({ timeout: 15_000 });
  await expect(laptop.getByText("Third is in the next round.")).toBeVisible();
  await expect(phone.getByText("Third is in the next round.")).toBeVisible();
  await expect(third.getByRole("heading", { level: 1 })).toHaveText("You’re in the next round. Waiting for Laptop to start it.");
  await expect(third.locator(".card")).toHaveCount(0);
  await look(third, "between-2-next-round-phone");

  // The phone's owner has gone home.
  await phone.close();
  await laptop.getByRole("button", { name: "Remove someone" }).click();
  for (const name of ["Remove Phone", "Remove Third"]) await expect(laptop.getByRole("button", { name })).toBeInViewport({ ratio: 1 });
  await look(laptop, "between-3-removing-laptop");
  await laptop.getByRole("button", { name: "Remove Phone" }).click();
  await expect(laptop.getByRole("button", { name: "Remove Phone" })).toHaveCount(0);
  await again.click();
  await expect(third.getByRole("timer")).toBeVisible();
  await typePrice(third, "₦9,100");
  await typePrice(laptop, "₦9,800");
  // Nobody is waited for: the result is there long before the 90 seconds are over.
  await expect(third.locator(".card.lowest")).toContainText("₦9,100", { timeout: 15_000 });

  // And with nobody left, the code is there to let someone in.
  await laptop.getByRole("button", { name: "Remove someone" }).click();
  await laptop.getByRole("button", { name: "Remove Third" }).click();
  await expect(laptop.getByText("Waiting for one more device.")).toBeVisible();
  await expect(again).toBeDisabled();
  await expect(laptop.getByText(`Room code ${room.slice(-4)}`)).toBeVisible();
});
