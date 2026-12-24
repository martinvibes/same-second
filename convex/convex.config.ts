import aggregate from "@convex-dev/aggregate/convex.config";
import presence from "@convex-dev/presence/convex.config";
import rateLimiter from "@convex-dev/rate-limiter/convex.config";
import staticHosting from "@convex-dev/static-hosting/convex.config";
import workpool from "@convex-dev/workpool/convex.config";
import { defineApp } from "convex/server";
import { v } from "convex/values";

// The site owns "/". The app has no HTTP routes of its own; any would live under /api.
const app = defineApp({ httpPrefix: "/api", env: { ADDRESS_SECRET: v.optional(v.string()) } });
app.use(staticHosting, { httpPrefix: "/" });
app.use(presence);
app.use(rateLimiter);
app.use(workpool);
app.use(workpool, { name: "demoReaders" }); // a queue of its own, so demos never hold up a round
app.use(aggregate);

export default app;
