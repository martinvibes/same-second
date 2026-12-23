// The browser tests play real rounds, and only ever on a server on this computer.
import { existsSync, readFileSync } from "node:fs";

const settings = existsSync(".env.local") ? readFileSync(".env.local", "utf8") : "";
const address = /^VITE_CONVEX_URL=(\S+)/m.exec(settings)?.[1];

/** This copy is set up with a server on the internet, which tests leave alone. */
export const elsewhere = address !== undefined && !/^http:\/\/(127\.0\.0\.1|localhost):/.test(address);
