// Draws public/share.png, the picture that goes with a shared link, from the app's own ring and type:
//
//   npm run picture        (needs Chrome)
import { chromium } from "@playwright/test";
import { createServer } from "vite";
import { picture } from "./sitePicture.ts";

const server = await createServer({ server: { port: 4990 } });
await server.listen();
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.goto(`${server.resolvedUrls!.local[0]}scripts/picture.html`);
await page.getByRole("heading").waitFor();
await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: `public/${picture}` });
await browser.close();
await server.close();
