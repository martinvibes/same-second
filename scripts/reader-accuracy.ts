// Measures how well a model reads real screenshots. With `npx convex dev` running:
//
//   node scripts/reader-accuracy.ts --model <id> [--limit n]
//
// Put the screenshots (png, jpg or webp) in private/shots, which git ignores, next to labels.json:
// a list with one entry for each screenshot, saying what a person sees on it.
//
//   file         the screenshot's file name
//   app          the app's name; "Booking.com" is treated as a hotel, anything else as a ride
//   priceText    the price the person would pay, as written, or null on a screen with no price
//   option       the ride type or room it belongs to, or null if none is named
//   clock        the time on the device's clock, or null if none shows
//   currency     the price's three-letter currency code, or null when priceText is null
//   otherPrices  every other price on the screen, crossed-out ones included ([] if none)
//
// Include crossed-out prices, several ride types, dark mode and a screen that shows no price.
// Each screenshot is uploaded to the dev deployment, read and deleted. Only file names and totals
// are printed.
import { execFile } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import type { Io } from "./readerRun";
import type { Label } from "./readerScore";

// The shared code imports without file extensions, which Node needs to be told about.
registerHooks({
  resolve(specifier, context, next) {
    try {
      return next(specifier, context);
    } catch (error) {
      if (!specifier.startsWith(".")) throw error;
      return next(`${specifier}.ts`, context);
    }
  },
});
const { mediaType, parseArgs, readLabels, summary } = await import("./readerScore.ts");
const { runAll } = await import("./readerRun.ts");

const SHOTS = fileURLToPath(new URL("../private/shots/", import.meta.url));
const AT_ONCE = 5;
const run = promisify(execFile);

function stop(message: string): never {
  console.error(message);
  process.exit(1);
}

// Nothing from a reply or a failed command is printed: either could quote what's on a screen.
async function json(text: Promise<string>) {
  try {
    return JSON.parse(await text);
  } catch {
    throw new Error("No usable answer.");
  }
}

const convex = (name: string, args: object) =>
  json(run("npx", ["convex", "run", `readerCheck:${name}`, JSON.stringify(args)]).then(r => r.stdout));

async function upload(label: Label): Promise<string> {
  const uploaded = await fetch(await convex("uploadUrl", {}), {
    method: "POST", headers: { "Content-Type": mediaType(label.file) }, body: readFileSync(SHOTS + label.file),
  });
  if (!uploaded.ok) throw new Error("The upload was refused.");
  return (await json(uploaded.text())).storageId;
}

const args = parseArgs(process.argv.slice(2));
if ("problem" in args) stop(args.problem);
if (!existsSync(SHOTS)) stop("There's no private/shots folder. Put the screenshots and labels.json in it.");
if (!existsSync(`${SHOTS}labels.json`)) stop("There's no private/shots/labels.json.");
const labels = readLabels(readFileSync(`${SHOTS}labels.json`, "utf8"));
if ("problem" in labels) stop(labels.problem);
const chosen = labels.slice(0, args.limit);
if (chosen.length === 0) stop("labels.json is empty.");
const missing = chosen.find(label => !existsSync(SHOTS + label.file));
if (missing) stop(`labels.json names a file that isn't there: ${missing.file}`);

const io: Io = {
  upload,
  read: storageId => convex("read", { storageId, model: args.model }),
  remove: storageId => run("npx", ["convex", "run", "readerCheck:remove", JSON.stringify({ storageId })]),
};
// Ctrl-C starts nothing new, and still clears up. A second one quits at once.
let interrupted = false;
process.once("SIGINT", () => {
  interrupted = true;
});
const { results, failed, left } = await runAll(chosen, AT_ONCE, io,
  (file, result) => console.log(`${file}: ${result.outcome === "service" ? "service failure" : result.outcome}`),
  () => interrupted);

if (left > 0) {
  console.error(`${left} uploaded screenshot(s) are still in storage. Delete them on the Files page of the `
    + "dashboard (npx convex dashboard).");
}
// Not the model's doing, so nothing is totalled: better no numbers than wrong ones.
if (failed !== null) {
  stop(`Couldn't run ${failed}. Check that \`npx convex dev\` is running; \`npx convex logs\` has the details.`);
}
if (interrupted) stop("Stopped before the end, so there are no totals.");
console.log(summary(results).join("\n"));
if (results.some(r => r.outcome === "service")) process.exitCode = 1;
