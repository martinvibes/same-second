import type { Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";

// Deleting a file that's already gone throws.
export async function deletePicture(ctx: MutationCtx, id: Id<"_storage"> | undefined): Promise<void> {
  if (id && await ctx.db.system.get("_storage", id)) await ctx.storage.delete(id);
}
