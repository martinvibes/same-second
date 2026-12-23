// A stand-in for the server that answers each query by its name, such as "publish:stats". An Error
// is thrown while drawing, as Convex does when a query fails.
import { getFunctionName, type FunctionReference } from "convex/server";
import { vi } from "vitest";

export const queries: Record<string, unknown> = {};
export const calls: Record<string, ReturnType<typeof vi.fn<(args: object) => Promise<unknown>>>> = {};

export function clearServer() {
  for (const kept of [queries, calls]) for (const name of Object.keys(kept)) delete kept[name];
}

const called = (name: string) => (calls[name] ??= vi.fn<(args: object) => Promise<unknown>>(async () => ({ ok: true })));

/** Takes the place of "convex/react". */
export const convexReact = {
  useQuery: (reference: FunctionReference<"query">) => {
    const answer = queries[getFunctionName(reference)];
    if (answer instanceof Error) throw answer;
    return answer;
  },
  useMutation: (reference: FunctionReference<"mutation">) => called(getFunctionName(reference)),
  useConvexConnectionState: () => ({ isWebSocketConnected: true }),
};
