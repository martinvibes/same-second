import { defineConfig } from "@playwright/test";

const port = Number(process.env.E2E_PORT ?? 4951);

export default defineConfig({
  testDir: "tests/e2e",
  // The installed Chrome: pictures can only be tested where they can really be decoded.
  use: { channel: "chrome", baseURL: `http://localhost:${port}` },
  // Vite serves test pages from tests/e2e, which the build never includes.
  webServer: { command: `vite --port ${port} --strictPort`, url: `http://localhost:${port}/tests/e2e/blank.html` },
});
