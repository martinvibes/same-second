// The picture that chat apps show with a shared link. They need its full address, which is only known
// when the website is built.
import type { HtmlTagDescriptor } from "vite";

export const picture = "share.png"; // in public/, drawn by scripts/draw-picture.ts

type Env = Record<string, string | undefined>;

/** Where this build will be served, or null if nothing says so. */
export function siteUrl({ VITE_SITE_URL, VITE_CONVEX_URL }: Env): string | null {
  if (VITE_SITE_URL && URL.canParse(VITE_SITE_URL)) return new URL(VITE_SITE_URL).origin;
  if (!VITE_CONVEX_URL || !URL.canParse(VITE_CONVEX_URL)) return null;
  const { protocol, hostname } = new URL(VITE_CONVEX_URL);
  // Convex serves a deployment's website next to its backend.
  return hostname.endsWith(".convex.cloud") ? `${protocol}//${hostname.replace(/cloud$/, "site")}` : null;
}

export function sitePicture(env: Env): HtmlTagDescriptor[] {
  const site = siteUrl(env);
  if (!site) return [];
  const meta = (property: string, content: string): HtmlTagDescriptor =>
    ({ tag: "meta", attrs: { property, content }, injectTo: "head" });
  return [
    meta("og:image", `${site}/${picture}`),
    meta("og:image:alt", "Same ride. Same second. Who’s paying more?"),
  ];
}
