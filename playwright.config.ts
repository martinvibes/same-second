import { defineConfig } from "@playwright/test";

const port = Number(process.env.E2E_PORT ?? 4951);
const live = process.env.LIVE_URL; // a deployed site, to play a round on instead of this machine

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  // The installed Chrome: pictures can only be tested where they can really be decoded.
  use: { channel: "chrome", baseURL: live ?? `http://localhost:${port}` },
  // Vite serves test pages from tests/e2e, which the build never includes.
  webServer: live ? undefined
    : { command: `vite --port ${port} --strictPort`, url: `http://localhost:${port}/tests/e2e/blank.html` },
});
