// One answer from the server is lost to an error in the middle of a round, as happens when a server is
// overloaded. The round goes on.
import { expect } from "@playwright/test";
import { join, needsBackend, openRoom, people, test, typePrice } from "./play";

needsBackend();

test("a failed answer in the middle of a round is asked for again, and nothing on screen is lost", async ({ browser }) => {
  const { laptop, phone } = await people(browser);
  let fail = false;
  let failed = 0;
  await phone.routeWebSocket(/\/api\/.*sync$/, socket => {
    const server = socket.connectToServer();
    server.onMessage(message => {
      const sent = JSON.parse(String(message));
      if (fail && sent.type === "Transition" && sent.modifications.length > 0) {
        fail = false;
        failed += sent.modifications.length;
        sent.modifications = sent.modifications.map(({ queryId, journal }: { queryId: number; journal: unknown }) =>
          ({ type: "QueryFailed", queryId, errorMessage: "Server Error", logLines: [], journal }));
        return socket.send(JSON.stringify(sent));
      }
      socket.send(message);
    });
  });

  await phone.goto(await openRoom(laptop));
  await join(phone);
  await laptop.getByRole("button", { name: "Start the countdown" }).click();
  await phone.getByRole("button", { name: "Type the price instead" }).click({ timeout: 15_000 });
  await phone.getByLabel("Price, as you see it").fill("₦8,4");

  fail = true;
  await typePrice(laptop, "₦9,800");
  await expect.poll(() => failed).toBeGreaterThan(0);
  await expect(phone.getByLabel("Price, as you see it")).toHaveValue("₦8,4");

  await phone.getByLabel("Price, as you see it").fill("₦8,450");
  await phone.getByRole("radio", { name: /as the room asked/ }).check();
  await phone.getByRole("button", { name: "Lock it in" }).click();
  for (const page of [laptop, phone]) await page.locator(".cards.turned").waitFor({ timeout: 10_000 });
});

test("a phone that loses its network says so at once, and is back in the room by itself", async ({ browser }) => {
  const { laptop, phone } = await people(browser);
  await phone.goto(await openRoom(laptop));
  await join(phone);
  await phone.getByText("Waiting for Laptop to start.").waitFor();
  const line = phone.getByText("Your connection dropped. Trying again.");
  await phone.context().setOffline(true);
  await expect(line).toBeVisible({ timeout: 1_500 });
  await phone.context().setOffline(false);
  await expect(line).toBeHidden({ timeout: 20_000 });
});
