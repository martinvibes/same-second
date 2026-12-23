// Puts each screenshot through upload and read, so that none is left in storage. Files and network are passed in.
import { score, type Label, type Result } from "./readerScore";
import type { RawReading } from "../shared/types";

export type Reply = {
  raw: RawReading | null; costUsd: number; seconds: number;
  reason?: "timeout" | "bad_reply" | "service"; status?: number | null;
};
export type Io = {
  upload(label: Label): Promise<string>; // the storage id
  read(storageId: string): Promise<Reply>;
  remove(storageId: string): Promise<unknown>;
};

function resultOf(label: Label, { raw, costUsd, seconds, reason, status }: Reply): Result {
  const scored = reason === "service" ? { outcome: "service" as const, clockRight: null } : score(label, raw);
  return { ...scored, costUsd, seconds, status: status ?? null };
}

/**
 * After a failure or a request to stop, no new screenshot is started. Those in flight finish, then any
 * upload whose read didn't complete is deleted. `left` counts the ones that couldn't be deleted.
 */
export async function runAll(labels: Label[], atOnce: number, io: Io,
  report: (file: string, result: Result) => void = () => {}, stopped = () => false):
  Promise<{ results: Result[]; failed: string | null; left: number }> {
  const results: Result[] = [];
  const unread = new Set<string>();
  let failed: string | null = null;
  let next = 0;
  await Promise.all(Array.from({ length: atOnce }, async () => {
    while (failed === null && !stopped() && next < labels.length) {
      const label = labels[next++];
      try {
        const storageId = await io.upload(label);
        unread.add(storageId);
        const reply = await io.read(storageId);
        unread.delete(storageId);
        const result = resultOf(label, reply);
        results.push(result);
        report(label.file, result);
      } catch {
        // What was thrown isn't kept: it can quote what was read off a screen.
        failed ??= label.file;
      }
    }
  }));
  const deleted = await Promise.allSettled([...unread].map(async storageId => io.remove(storageId)));
  return { results, failed, left: deleted.filter(d => d.status === "rejected").length };
}
