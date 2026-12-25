import { expect, test } from "vitest";
import { shortAddress } from "../../src/lib/shortAddress";

const SITE = "https://same.example";
test.each([
  ["Convex's own address goes to the short one", SITE, "https://made-up-1.convex.site/", "https://same.example/"],
  ["and keeps the page", SITE, "https://made-up-1.eu-west-1.convex.site/r/0042?a=1#b", "https://same.example/r/0042?a=1#b"],
  ["the short one stays", SITE, "https://same.example/r/0042", null],
  ["so does this computer", SITE, "http://localhost:4931/solo", null],
  ["and a name that only looks like Convex's", SITE, "https://convex.site.example/", null],
  ["a build that knows no short address goes nowhere", undefined, "https://made-up-1.convex.site/", null],
  ["nor one whose short address is Convex's own", "https://made-up-1.convex.site", "https://made-up-1.convex.site/", null],
])("%s", (_, site, here, expected) => expect(shortAddress(site, here)).toBe(expected));
