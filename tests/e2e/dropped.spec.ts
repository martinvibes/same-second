// One answer from the server is lost to an error in the middle of a round, as happens when a server is
// overloaded. The round goes on.
import { expect, test } from "@playwright/test";
import { join, needsBackend, openRoom, people, typePrice } from "./play";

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
