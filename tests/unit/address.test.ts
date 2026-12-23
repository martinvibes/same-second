import { expect, test } from "vitest";
import { network } from "../../convex/address";

test.each([
  ["203.0.113.7", "203.0.113.7"],
  ["::ffff:203.0.113.7", "203.0.113.7"],
  ["::ffff:cb00:7107", "0:0:0:0:0:ffff:cb00:7107"], // the same kind in hex: each stays its own
  ["2001:0DB8:0001:0002:aaaa:bbbb:cccc:dddd", "2001:db8:1:0"],
  ["2001:db8:1:12ff::1", "2001:db8:1:1200"], // one home's 256 networks count together
  ["2001:db8:1:1300::1", "2001:db8:1:1300"],
  ["2001:db8::1", "2001:db8:0:0"],
  ["fe80::1%en0", "fe80:0:0:0"],
  ["::1", "0:0:0:0"],
])("%s counts as %s", (ip, counted) => {
  expect(network(ip)).toBe(counted);
});
