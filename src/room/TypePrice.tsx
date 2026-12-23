import type { Edits } from "../../shared/match";
import type { Target } from "../../shared/types";

type Props = { target: Target; onSend: (edits: Edits) => Promise<unknown>; onBack?: () => void };

export function TypePrice(props: Props) {
  void props;
  return null;
}
