import { defineConfig } from "@playwright/test";
import { elsewhere } from "./tests/e2e/backend.ts";

const port = 4951;

// A Convex server on this computer, with no account. It writes its address where Vite looks for it.
// Stop `npm run dev` first: a copy of the project runs one of each at a time.
const convex = {
  command: "convex dev",
  env: { CONVEX_AGENT_MODE: "anonymous" },
  wait: { stderr: /functions ready/ },
  timeout: 180_000, // the first time, it downloads that server
};

const vite = {
  command: `vite --port ${port} --strictPort`,
  env: elsewhere ? { VITE_CONVEX_URL: "" } : undefined,
  // It serves test pages from tests/e2e, which the build never includes.
  url: `http://localhost:${port}/tests/e2e/blank.html`,
};

export default defineConfig({
  testDir: "tests/e2e",
  // The installed Chrome: pictures can only be tested where they can really be decoded.
  use: { channel: "chrome", baseURL: `http://localhost:${port}` },
  webServer: elsewhere ? [vite] : [convex, vite],
});
