import { ConvexReactClient } from "convex/react";

const url = import.meta.env.VITE_CONVEX_URL;

// Null in a build with no backend, so the pages that need none still open.
export const convex: ConvexReactClient | null = url ? new ConvexReactClient(url) : null;
