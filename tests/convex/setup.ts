/// <reference types="vite/client" />
import aggregate from "@convex-dev/aggregate/test";
import presence from "@convex-dev/presence/test";
import rateLimiter from "@convex-dev/rate-limiter/test";
import staticHosting from "@convex-dev/static-hosting/test";
import workpool from "@convex-dev/workpool/test";
import { convexTest } from "convex-test";
import schema from "../../convex/schema";

const modules = import.meta.glob("../../convex/**/*.{ts,js}");

// Names must match the ones used in convex/convex.config.ts.
export function initTest(options: { transactionLimits?: boolean } = {}) {
  const t = convexTest({ schema, modules, ...options });
  staticHosting.register(t);
  presence.register(t);
  rateLimiter.register(t);
  workpool.register(t);
  workpool.register(t, "demoReaders");
  aggregate.register(t);
  return t;
}
