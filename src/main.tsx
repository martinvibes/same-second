import { ConvexProvider } from "convex/react";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { Crash } from "./components/Crash";
import { convex } from "./lib/convex";
import { startMonitoring } from "./lib/sentry";
import { shortAddress } from "./lib/shortAddress";
import "@fontsource-variable/archivo/wdth.css";
import "./styles/tokens.css";
import "./styles/base.css";

const shorter = shortAddress(import.meta.env.VITE_SITE_URL, location.href);
if (shorter) location.replace(shorter);
else {
  void startMonitoring();
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <Crash>{convex ? <ConvexProvider client={convex}><App /></ConvexProvider> : <App />}</Crash>
    </StrictMode>,
  );
}
