// For a room opened from /solo: one person, two devices. Only the device that opened it knows, because
// the note is in its browser history. To the server it's a room like any other.
import { Link } from "wouter";
import { useHistoryState } from "wouter/use-browser-location";
import type { Target } from "../../shared/types";
import type { Result } from "./words";

export const ON_THEIR_OWN = { onTheirOwn: true };
export const SAME_ON_BOTH = "Same price on both this time.";

export function useSameOnBoth(result: Result | null): boolean {
  const state = useHistoryState<Partial<typeof ON_THEIR_OWN> | null>();
  if (!state?.onTheirOwn || result?.verdict.kind !== "same") return false;
  const { compared, excluded, absent } = result.verdict;
  return compared.length === 2 && excluded.length + absent.length === 0;
}

export function TryAnother({ kind, result }: { kind: Target["kind"]; result: Result }) {
  if (!useSameOnBoth(result)) return null;
  return <Link href="/solo" className="button second">{kind === "hotel" ? "Try another hotel" : "Try another ride"}</Link>;
}
