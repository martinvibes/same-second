import type { Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";

/** Whether a round or a demo has this picture. Asked before anyone may name it, and before it's swept away. */
export async function isTaken(ctx: MutationCtx, id: Id<"_storage">): Promise<boolean> {
  const entry = await ctx.db.query("entries").withIndex("by_storage", q => q.eq("storageId", id)).first();
  return !!entry || !!await ctx.db.query("demos").withIndex("by_storage", q => q.eq("storageId", id)).first();
}

// Deleting a file that's already gone throws.
export async function deletePicture(ctx: MutationCtx, id: Id<"_storage"> | undefined): Promise<void> {
  if (id && await ctx.db.system.get("_storage", id)) await ctx.storage.delete(id);
}
