export const DEAL_ATTACHMENT_MAX_SIZE = 25 * 1024 * 1024;
export const DEAL_ATTACHMENT_MAX_TOTAL = 50 * 1024 * 1024;
export const DEAL_ATTACHMENT_MAX_COUNT = 10;
export const DEAL_ATTACHMENT_ACCEPT = ".pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,.png,.jpg,.jpeg";
export type DealAttachment = {
  id: string;
  fileName: string;
  fileSize: number;
  sendWithQuote: boolean;
};
export type PendingDealAttachment = DealAttachment & { file: File };
export function validateDealAttachment(file: { name: string; size: number }) {
  const extension = file.name.toLowerCase().match(/\.[^.]+$/)?.[0];
  if (!extension || !DEAL_ATTACHMENT_ACCEPT.split(",").includes(extension)) return "Kies een PDF, Word-, Excel-, CSV-, tekstbestand of afbeelding (PNG/JPG).";
  if (file.size <= 0 || file.size > DEAL_ATTACHMENT_MAX_SIZE) return "Een bijlage mag niet leeg zijn en maximaal 25 MB groot zijn.";
  return "";
}
export async function uploadDealAttachments(dealId: string, attachments: PendingDealAttachment[]) {
  for (const attachment of attachments) {
    const form = new FormData();
    form.set("file", attachment.file);
    form.set("id", attachment.id);
    form.set("sendWithQuote", String(attachment.sendWithQuote));
    const response = await fetch(`/api/deals/${encodeURIComponent(dealId)}/attachments`, { method: "POST", body: form });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || `Bijlage ${attachment.fileName} kon niet worden opgeslagen.`);
  }
}
