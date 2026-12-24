import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { picture, sitePicture, siteUrl } from "../../scripts/sitePicture";

describe("the site's own address, for the picture that goes with a shared link", () => {
  test.each<[string, Record<string, string>, string | null]>([
    ["the address it's told", { VITE_SITE_URL: "https://same.example" }, "https://same.example"],
    ["which wins, with or without a slash at the end",
      { VITE_SITE_URL: "https://same.example/", VITE_CONVEX_URL: "https://made-up-1.convex.cloud" }, "https://same.example"],
    ["the site that belongs to a Convex backend", { VITE_CONVEX_URL: "https://made-up-1.convex.cloud" }, "https://made-up-1.convex.site"],
    ["also in a region", { VITE_CONVEX_URL: "https://made-up-1.eu-west-1.convex.cloud/" }, "https://made-up-1.eu-west-1.convex.site"],
    ["none for a backend on this computer", { VITE_CONVEX_URL: "http://127.0.0.1:3210" }, null],
    ["none for a name that only looks like one", { VITE_CONVEX_URL: "https://convex.cloud.example" }, null],
    ["none with nothing set", {}, null],
    ["none for what isn't an address", { VITE_SITE_URL: "same.example" }, null],
  ])("%s", (_, env, url) => expect(siteUrl(env)).toBe(url));

  test("the page names the picture by its full address, or not at all", () => {
    const [tag] = sitePicture({ VITE_SITE_URL: "https://same.example" });
    expect(tag).toMatchObject({ tag: "meta", attrs: { property: "og:image", content: "https://same.example/share.png" } });
    expect(sitePicture({})).toEqual([]);
  });
});

test("the picture is 1200 x 630 and light", () => {
  const png = readFileSync(`public/${picture}`);
  expect(png.subarray(1, 4).toString()).toBe("PNG");
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
  expect(png.length).toBeLessThan(200_000);
});

test("the page says what it is to whoever gets the link", () => {
  const html = readFileSync("index.html", "utf8");
  const said = (name: string) => new RegExp(`<meta (?:name|property)="${name}" content="([^"]+)"`).exec(html)?.[1];
  expect(said("og:title")).toBe("Same Second");
  expect(said("og:description")).toBe(said("description"));
  expect(said("twitter:card")).toBe("summary_large_image");
});
