# Hackathon log

- **Project:** Same Second
- **Event:** Build Break
- **What it does:** A web app for checking the price of the same ride or hotel on several devices at the same moment; so far only the empty shell exists.
- **Live app:** not deployed
- **Repo:** none
- **Frontend:** not deployed
- **Convex deployment:** not deployed
- **Components:** @convex-dev/static-hosting, @convex-dev/presence, @convex-dev/rate-limiter, @convex-dev/workpool, @convex-dev/aggregate
- **Partner stack:** convex
- **Convex features:** schema (no tables yet), registered components
- **Auth:** none
- **AI models:** none
- **Started:** 2026-12-22T21:45:55Z
- **Last updated:** 2026-12-22T21:52:36Z

## Partner evidence

- **Convex:** app config with five registered components and an empty schema (`convex/convex.config.ts`, `convex/schema.ts`)

## Log

### 2026-12-22 - 39b2fac
Started the app: a home page with the two ways in, and a "not ready yet" page
for the parts still to come (`src/App.tsx`, `src/pages/Home.tsx`). Registered
five Convex components with an empty schema (`convex/convex.config.ts`,
`convex/schema.ts`) and added tests for the pages and the component setup
(`tests/`). Not deployed yet.
