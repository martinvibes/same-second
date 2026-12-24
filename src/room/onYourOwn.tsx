// For a room opened from /solo: one person, two devices. Only the device that opened it knows, because
// the note is in its browser history. To the server it's a room like any other.
import { Link } from "wouter";
import { useHistoryState } from "wouter/use-browser-location";
import type { Target } from "../../shared/types";
import type { View } from "./Reveal";
import type { Own, Result } from "./words";

export const ON_THEIR_OWN = { onTheirOwn: true };
export const SAME_ON_BOTH = "Same price on both this time.";

const useOnTheirOwn = () => useHistoryState<Partial<typeof ON_THEIR_OWN> | null>()?.onTheirOwn === true;

/** What to call the two devices in the round, or null if the people in it go by their names. */
export function useOwnDevices({ meId, players, round }: View): Own {
  const onTheirOwn = useOnTheirOwn();
  if (!onTheirOwn || round?.statuses.length !== 2) return null;
  const kindOf = (id: string) => [...round.result?.prices ?? [], ...players].find(p => p.playerId === id)?.device;
  const other = round.statuses.find(({ playerId }) => playerId !== meId)!.playerId;
  const [mine, theirs] = [kindOf(meId), kindOf(other)];
  if (!mine || !theirs) return null;
  return { [meId]: `your ${mine}`, [other]: mine === theirs ? `your other ${theirs}` : `your ${theirs}` };
}

export function useSameOnBoth(result: Result | null): boolean {
  const onTheirOwn = useOnTheirOwn();
  if (!onTheirOwn || result?.verdict.kind !== "same") return false;
  const { compared, excluded, absent } = result.verdict;
  return compared.length === 2 && excluded.length + absent.length === 0;
}

export function TryAnother({ kind, result }: { kind: Target["kind"]; result: Result }) {
  if (!useSameOnBoth(result)) return null;
  return <Link href="/solo" className="button second">{kind === "hotel" ? "Try another hotel" : "Try another ride"}</Link>;
}
