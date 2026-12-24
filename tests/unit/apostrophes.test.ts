// Every sentence on screen has curly apostrophes. This looks through the source for straight ones.
import { readdirSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";

const SERVER_WORDS = "lib/sentry.ts"; // the server's own messages, written as the server writes them

test("no text of the website has a straight apostrophe", () => {
  const files = readdirSync("src", { recursive: true, encoding: "utf8" }).filter(name => /\.tsx?$/.test(name));
  expect(files.length).toBeGreaterThan(40);
  const straight = files.filter(name => name !== SERVER_WORDS).flatMap(name => {
    const source = readFileSync(`src/${name}`, "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*/g, "$1"); // comments may
    return source.split("\n").filter(line => /[a-z]'(s|t|re|ve|ll|d|m)\b|[a-z]s' /i.test(line)).map(line => `${name}: ${line.trim()}`);
  });
  expect(straight).toEqual([]);
});
