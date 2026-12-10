import { canReadAllDeals, isLocalAdmin, requireLocalUser } from "@/lib/local-auth";
import { executeLocalTableQuery } from "@/lib/local-table";
import { query } from "@/lib/local-db";
import { readStoredFile } from "@/lib/local-storage";
import { implementationFileMimeType } from "@/lib/implementation-files";
import type { DealAttachment } from "@/lib/deal-attachments";

export const DEAL_ATTACHMENT_BUCKET = "deal-attachments";
export const validAttachmentId = (id: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
export type AttachmentRow = { id: string; deal_id: string; file_name: string; file_size: number; send_with_quote: boolean; storage_path: string };
export function attachmentMetadata(row: AttachmentRow): DealAttachment {
  return { id: row.id, fileName: row.file_name, fileSize: Number(row.file_size), sendWithQuote: row.send_with_quote };
}
export async function requireDealAttachmentAccess(request: Request, dealId: string, write = false) {
  const actor = await requireLocalUser(request);
  if (!actor.ok) return { ok: false as const, status: 401, error: "Niet ingelogd." };
  if (!validAttachmentId(dealId)) return { ok: false as const, status: 400, error: "Ongeldige deal." };
  const result = await executeLocalTableQuery({ table: "deals", action: "select", select: "id,user_id", filters: [{ column: "id", op: "eq", value: dealId }], maybeSingle: true }, { user: actor.user, profile: actor.profile });
  const deal = result.data as { id: string; user_id: string } | null;
  if (!deal) return { ok: false as const, status: 404, error: "Deal niet toegankelijk." };
  if (write && deal.user_id !== actor.user.id && !canReadAllDeals(actor.profile.role) && !isLocalAdmin(actor.profile)) return { ok: false as const, status: 403, error: "Geen rechten om bijlagen te wijzigen." };
  return { ok: true as const, actor };
}
export async function listDealAttachmentRows(dealId: string) {
  const result = await query<AttachmentRow>("select * from public.deal_attachments where deal_id=$1 order by created_at,id", [dealId]);
  return result.rows;
}
export async function getDealEmailAttachments(dealId: string) {
  const rows = await listDealAttachmentRows(dealId);
  return Promise.all(rows.filter(row => row.send_with_quote).map(async row => ({
    fileName: row.file_name,
    contentType: implementationFileMimeType(row.file_name),
    fileContent: await readStoredFile(DEAL_ATTACHMENT_BUCKET, row.storage_path),
  })));
}
