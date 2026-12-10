import { NextResponse } from "next/server";
import { query } from "@/lib/local-db";
import { readStoredFile, removeStoredFiles } from "@/lib/local-storage";
import { implementationFileAttachmentHeader } from "@/lib/implementation-files";
import { attachmentMetadata, DEAL_ATTACHMENT_BUCKET, requireDealAttachmentAccess, validAttachmentId, type AttachmentRow } from "@/lib/deal-attachments-server";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
type Context = { params: Promise<{ dealId: string; fileId: string }> };
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
async function handle(request: Request, context: Context) {
  try {
    const { dealId, fileId } = await context.params;
    const access = await requireDealAttachmentAccess(request, dealId, request.method !== "GET");
    if (!access.ok) return json({ error: access.error }, access.status);
    if (!validAttachmentId(fileId)) return json({ error: "Ongeldige bijlage." }, 400);
    const result = await query<AttachmentRow>("select * from public.deal_attachments where deal_id=$1 and id=$2", [dealId, fileId]);
    const row = result.rows[0];
    if (!row) return json({ error: "Bijlage niet gevonden." }, 404);
    if (request.method === "PATCH") {
      const body = await request.json();
      if (typeof body.sendWithQuote !== "boolean") return json({ error: "Ongeldige verzendkeuze." }, 400);
      const updated = await query<AttachmentRow>("update public.deal_attachments set send_with_quote=$3 where deal_id=$1 and id=$2 returning *", [dealId, fileId, body.sendWithQuote]);
      return json({ attachment: attachmentMetadata(updated.rows[0]) });
    }
    if (request.method === "DELETE") {
      await query("delete from public.deal_attachments where deal_id=$1 and id=$2", [dealId, fileId]);
      await removeStoredFiles(DEAL_ATTACHMENT_BUCKET, [row.storage_path]);
      return json({ ok: true });
    }
    const data = await readStoredFile(DEAL_ATTACHMENT_BUCKET, row.storage_path);
    return new Response(new Uint8Array(data), { headers: {
      "Cache-Control": "private, no-store", "Content-Disposition": implementationFileAttachmentHeader(row.file_name),
      "Content-Type": "application/octet-stream", "Content-Length": String(data.length), "Content-Security-Policy": "sandbox", "X-Content-Type-Options": "nosniff",
    } });
  } catch { return json({ error: "Bijlage verwerken mislukt." }, 500); }
}
export const GET = handle;
export const PATCH = handle;
export const DELETE = handle;
