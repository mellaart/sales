import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { CustomerIntakeData } from "@/lib/customer-intake";
import { buildCustomerIntakePdf } from "@/lib/customer-intake-pdf";
import {
  fetchWithSmartTradeTimeout,
  getSmartTradePullConfig,
  getSmartTradePullHeaders,
} from "@/lib/smart-trade-pull-test";

export type CustomerIntakeAttachment = {
  relationId?: number;
  fileId?: number;
  documentId?: number;
  linkPending?: boolean;
};

function readId(value: unknown) {
  const id = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value;
  return typeof id === "number" && Number.isSafeInteger(id) && id > 0 ? id : null;
}

function unconfirmedLink(fileId: number) {
  return new Error(`De Smart Trade-bijlage kon niet worden bevestigd. Controleer bestands-ID ${fileId} op de relatiekaart.`);
}

// These responses explicitly reject the document creation request.
const REJECTED_DOCUMENT_STATUSES = new Set([400, 401, 403, 404, 405, 413, 415, 422, 429]);

export async function syncCustomerIntakeAttachment(
  relationId: number,
  formData: CustomerIntakeData,
  state: CustomerIntakeAttachment,
  save: (state: CustomerIntakeAttachment) => Promise<void>,
) {
  if (state.documentId) return;
  if (state.linkPending && state.fileId) throw unconfirmedLink(state.fileId);

  const { baseUrl } = getSmartTradePullConfig("live");
  const headers = getSmartTradePullHeaders("live");
  let fileId = state.fileId;
  if (!fileId) {
    const logo = await readFile(join(process.cwd(), "public", "smart-trade-logo.png")).catch(() => null);
    const { doc, fileName } = buildCustomerIntakePdf({ formData }, logo ? {
      alias: "smart-trade-logo",
      format: "PNG",
      dataUrl: `data:image/png;base64,${logo.toString("base64")}`,
    } : null);
    const upload = new FormData();
    upload.append("file", new Blob([doc.output("arraybuffer")], { type: "application/pdf" }), fileName);

    const response = await fetchWithSmartTradeTimeout(`${baseUrl}/files/upload`, headers, "live", {
      method: "POST",
      body: upload,
      redirect: "error",
    });
    if (!response.ok) throw new Error(`Klantformulier als PDF uploaden naar Smart Trade mislukt (HTTP ${response.status}).`);

    const body = await response.json().catch(() => null);
    const uploadedId = readId(body?.data?.id);
    if (!uploadedId) throw new Error("Smart Trade gaf geen geldig bestands-ID terug voor het klantformulier.");
    fileId = uploadedId;
  }

  // Persist the file before sending the non-idempotent link request. A lost
  // response cannot be checked via a Smart Trade documents GET endpoint.
  await save({ relationId, fileId, linkPending: true });
  const response = await fetchWithSmartTradeTimeout(`${baseUrl}/documents`, {
    ...headers,
    "content-type": "application/json",
  }, "live", {
    method: "POST",
    body: JSON.stringify({ file: fileId, sendWithInvoice: false, object: { type: "relatie", id: relationId } }),
    redirect: "error",
  }).catch(() => { throw unconfirmedLink(fileId); });

  if (REJECTED_DOCUMENT_STATUSES.has(response.status)) {
    await save({ relationId, fileId });
    throw new Error(`Klantformulier koppelen aan de Smart Trade-relatiekaart mislukt (HTTP ${response.status}).`);
  }
  if (!response.ok) throw unconfirmedLink(fileId);

  const body = await response.json().catch(() => null);
  const document = body?.data;
  const documentId = readId(document?.id);
  if (!documentId || document?.type !== "relatie" || readId(document.typeId) !== relationId || readId(document.file?.id) !== fileId) {
    throw unconfirmedLink(fileId);
  }
  await save({ relationId, fileId, documentId });
}
