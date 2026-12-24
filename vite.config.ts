import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";
import { sitePicture } from "./scripts/sitePicture.ts";

export default defineConfig(({ mode }) => ({
  plugins: [
    react(),
    { name: "shared-link-picture", transformIndexHtml: () => sitePicture(loadEnv(mode, import.meta.dirname, "VITE_")) },
  ],
}));
