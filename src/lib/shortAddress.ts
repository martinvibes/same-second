/** Where to go instead, if the page was opened at the long address Convex gave the site. */
export function shortAddress(site: string | undefined, here: string): string | null {
  const { hostname, origin, pathname, search, hash } = new URL(here);
  if (!site || !hostname.endsWith(".convex.site") || new URL(site).origin === origin) return null;
  return new URL(site).origin + pathname + search + hash;
}
