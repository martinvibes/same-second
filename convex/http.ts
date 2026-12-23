// The app's own web addresses, all under /api (convex.config.ts). The website itself is static-hosting's.
import { httpRouter } from "convex/server";
import { preflight, receive } from "./arrival";

const http = httpRouter();
http.route({ path: "/upload", method: "POST", handler: receive });
http.route({ path: "/upload", method: "OPTIONS", handler: preflight });

export default http;
