// Leave to send one picture. Its row keeps only a hash, and the ticket ends with the attempt it's for:
// when it's used, when a newer one begins, or with the row.
import { env } from "./_generated/server";
import { sha256 } from "./players";

export const NO_TICKET = { problem: "That picture was replaced or took too long. Send it again." };

export async function newTicket(): Promise<{ ticket: string; uploadUrl: string }> {
  const ticket = crypto.randomUUID();
  return { ticket: await sha256(ticket), uploadUrl: `${env.CONVEX_SITE_URL}/api/upload?ticket=${ticket}` };
}
