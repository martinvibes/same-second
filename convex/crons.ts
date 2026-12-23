// Deleting what /privacy promises to delete. Separate jobs, so one that fails doesn't stop the rest.
import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();
const every = { minutes: 10 };

crons.interval("delete old pictures", every, internal.cleanup.pictures, {});
crons.interval("delete unclaimed uploads", every, internal.cleanup.uploads, {});
crons.interval("delete old demos", every, internal.demoReading.sweep, {});
crons.interval("delete expired rooms", every, internal.expiry.rooms, {});
crons.interval("delete old rate limit counts", every, internal.expiry.limits, {});

export default crons;
