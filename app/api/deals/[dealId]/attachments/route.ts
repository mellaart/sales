import { NextResponse } from "next/server";
import { withTransaction } from "@/lib/local-db";
import { removeStoredFiles, writeStoredFile } from "@/lib/local-storage";
import { DEAL_ATTACHMENT_MAX_COUNT, DEAL_ATTACHMENT_MAX_TOTAL, validateDealAttachment } from "@/lib/deal-attachments";
import { attachmentMetadata, DEAL_ATTACHMENT_BUCKET, listDealAttachmentRows, requireDealAttachmentAccess, validAttachmentId, type AttachmentRow } from "@/lib/deal-attachments-server";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
type Context = { params: Promise<{ dealId: string }> };
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
export async function GET(request: Request, context: Context) {
  try {
    const { dealId } = await context.params;
    const access = await requireDealAttachmentAccess(request, dealId);
    if (!access.ok) return json({ error: access.error }, access.status);
    return json({ attachments: (await listDealAttachmentRows(dealId)).map(attachmentMetadata) });
  } catch { return json({ error: "Bijlagen laden mislukt." }, 500); }
}
export async function POST(request: Request, context: Context) {
  let writtenPath = "";
  try {
    const { dealId } = await context.params;
    const access = await requireDealAttachmentAccess(request, dealId, true);
    if (!access.ok) return json({ error: access.error }, access.status);
    const form = await request.formData();
    const file = form.get("file");
    const id = String(form.get("id") || "");
    if (!(file instanceof File) || !validAttachmentId(id)) return json({ error: "Ongeldige bijlage." }, 400);
    const error = validateDealAttachment(file);
    if (error) return json({ error }, 400);
    const result = await withTransaction(async client => {
      // Serializes uploads to enforce limits and make retries safe.
      await client.query("select id from public.deals where id=$1 for update", [dealId]);
      const existing = await client.query<AttachmentRow>("select * from public.deal_attachments where deal_id=$1", [dealId]);
      const duplicate = existing.rows.find(row => row.id === id);
      if (duplicate) {
        const updated = await client.query<AttachmentRow>("update public.deal_attachments set send_with_quote=$3 where deal_id=$1 and id=$2 returning *", [dealId, id, form.get("sendWithQuote") === "true"]);
        return { attachment: attachmentMetadata(updated.rows[0]) };
      }
      if (existing.rows.length >= DEAL_ATTACHMENT_MAX_COUNT || existing.rows.reduce((sum, row) => sum + Number(row.file_size), file.size) > DEAL_ATTACHMENT_MAX_TOTAL) return { error: "Maximaal 10 bijlagen en 50 MB per deal." };
      const storagePath = `${dealId}/${id}`;
      await writeStoredFile(DEAL_ATTACHMENT_BUCKET, storagePath, Buffer.from(await file.arrayBuffer()));
      writtenPath = storagePath;
      const inserted = await client.query<AttachmentRow>("insert into public.deal_attachments (id,deal_id,file_name,file_size,send_with_quote,storage_path) values ($1,$2,$3,$4,$5,$6) returning *", [id, dealId, file.name.replace(/[\\/\x00-\x1f]/g, "-").slice(0, 180), file.size, form.get("sendWithQuote") === "true", storagePath]);
      return { attachment: attachmentMetadata(inserted.rows[0]) };
    });
    return json(result, "error" in result ? 400 : 201);
  } catch {
    if (writtenPath) await removeStoredFiles(DEAL_ATTACHMENT_BUCKET, [writtenPath]).catch(() => undefined);
    return json({ error: "Bijlage opslaan mislukt. Je kunt de upload opnieuw proberen." }, 500);
  }
}
