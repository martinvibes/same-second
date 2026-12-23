// The caller's network address, only ever as a hash and only for rate limits.
import { env, type MutationCtx } from "./_generated/server";
import { sha256 } from "./players";

// One home can be given a whole IPv6 /56, 256 networks to pick from, so only that much of an address
// counts: three groups and half of the fourth.
export function network(ip: string): string {
  const address = ip.split("%")[0].toLowerCase();
  if (!address.includes(":")) return address;
  if (address.includes(".")) return address.slice(address.lastIndexOf(":") + 1); // IPv4 written as IPv6
  const [head, tail] = address.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const gap = tail === undefined ? 0 : Math.max(8 - left.length - right.length, 0);
  const groups = [...left, ...Array<string>(gap).fill("0"), ...right].map(group => parseInt(group, 16).toString(16));
  if (groups.slice(0, 6).join(":") === "0:0:0:0:0:ffff") return groups.join(":"); // IPv4 again, in hex
  return [...groups.slice(0, 3), (parseInt(groups[3], 16) & 0xff00).toString(16)].join(":");
}

// Anyone can hash every IPv4 address in a few minutes and look a stored one up. With a secret they can't.
export async function addressHash(ctx: MutationCtx): Promise<string | null> {
  const { ip } = await ctx.meta.getRequestMetadata();
  return ip ? sha256(`${env.ADDRESS_SECRET ?? ""}${network(ip)}`) : null;
}
