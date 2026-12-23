// Gets Consumer Reports' files. Their repo has no licence, so they're saved in .cache/, which git
// ignores, and never committed.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const COMMIT = "eff0e0a3643c33750f2d60917473af65de48e576";
const RAW = `https://raw.githubusercontent.com/consumerreports/instacart/${COMMIT}/`;
const CACHE = fileURLToPath(new URL(`../.cache/instacart-${COMMIT}/`, import.meta.url));

/** The text of safeway.csv and target.csv, or null if they aren't saved and there's no internet. */
export async function loadStudy(
  dir = CACHE,
  get: (url: string) => Promise<Response> = url => fetch(url, { signal: AbortSignal.timeout(20_000) }),
): Promise<string[] | null> {
  mkdirSync(dir, { recursive: true });
  const files: string[] = [];
  for (const name of ["safeway.csv", "target.csv"]) {
    const saved = join(dir, name);
    if (!existsSync(saved)) {
      let status: number;
      let text: string;
      try {
        const response = await get(RAW + name);
        status = response.status;
        text = await response.text();
      } catch {
        return null;
      }
      // An answer that isn't the file is a fault to look into, not a missing connection.
      if (status !== 200) throw new Error(`Couldn't download ${name}: status ${status}.`);
      // Renamed into place, so a stopped download never leaves half a file behind.
      writeFileSync(`${saved}.part`, text);
      renameSync(`${saved}.part`, saved);
    }
    files.push(readFileSync(saved, "utf8"));
  }
  return files;
}
