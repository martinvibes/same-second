import { mutation } from "./_generated/server";

// A mutation: a query's answer is cached, so it would hand out an old time.
// No rate limit: it reads and writes nothing, and a limit would add writes.
export const now = mutation({ args: {}, handler: async () => Date.now() });
