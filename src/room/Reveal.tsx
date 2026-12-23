import type { FunctionReturnType } from "convex/server";
import type { api } from "../../convex/_generated/api";

export type View = NonNullable<FunctionReturnType<typeof api.rooms.view>>;

// From the moment the result arrives: face down until `revealAt`, then everything about it.
export function Reveal(props: { view: View; onAgain: () => Promise<unknown> }) {
  void props;
  return null;
}
