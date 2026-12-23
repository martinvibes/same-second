import type { FunctionReturnType } from "convex/server";
import type { api } from "../../convex/_generated/api";
import type { Edits } from "../../shared/match";
import type { Target } from "../../shared/types";

type View = NonNullable<FunctionReturnType<typeof api.rooms.view>>;
export type Mine = NonNullable<NonNullable<View["round"]>["mine"]>;

type Props = {
  target: Target;
  mine: Mine;
  shot: string | null; // the picture they sent, if this tab still has it
  onConfirm: (edits: Edits) => Promise<unknown>;
  onSendAnother: (() => void) | null; // null once the 90 seconds are up
};

export function CheckYours(props: Props) {
  void props;
  return null;
}
