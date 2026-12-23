// The caller's network address, only ever as a hash and only for rate limits.
import type { MutationCtx } from "./_generated/server";
import { sha256 } from "./players";

// One home has a whole IPv6 /64 to pick from, so only the first four groups count.
export function network(ip: string): string {
  const address = ip.split("%")[0].toLowerCase();
  if (!address.includes(":")) return address;
  if (address.includes(".")) return address.slice(address.lastIndexOf(":") + 1); // IPv4 written as IPv6
  const [head, tail] = address.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const gap = tail === undefined ? 0 : Math.max(8 - left.length - right.length, 0);
  const groups = [...left, ...Array<string>(gap).fill("0"), ...right].map(group => parseInt(group, 16).toString(16));
  const mapped = groups.slice(0, 6).join(":") === "0:0:0:0:0:ffff"; // IPv4 again, in hex
  return groups.slice(0, mapped ? 8 : 4).join(":");
}

export async function addressHash(ctx: MutationCtx): Promise<string | null> {
  const { ip } = await ctx.meta.getRequestMetadata();
  return ip ? sha256(network(ip)) : null;
}
