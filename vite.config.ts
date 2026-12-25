import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";
import { sitePicture } from "./scripts/sitePicture.ts";

export default defineConfig(({ mode }) => ({
  plugins: [
    react(),
    { name: "shared-link-picture", transformIndexHtml: () => sitePicture(loadEnv(mode, import.meta.dirname, "VITE_")) },
  ],
  // Made only for Sentry, which reads them to show our own lines. `npm run sourcemaps` sends them and takes them out of dist.
  build: { sourcemap: loadEnv(mode, import.meta.dirname, "VITE_").VITE_SENTRY_DSN ? "hidden" : false },
}));
