import jsPDF from "jspdf";
import {
  normalizeCustomerIntakeData,
  type CustomerIntakeData,
} from "@/lib/customer-intake";
import { loadPdfImage, type PdfImageAsset } from "@/lib/pdf-image";

type CustomerIntakePdfInput = {
  customerName?: string;
  formData?: CustomerIntakeData | null;
};

type FieldCell = {
  label: string;
  value: string;
  labelWidth?: number;
};

const SMART_TRADE_LOGO_URL = "/smart-trade-logo.png";

async function loadLogo() {
  return loadPdfImage(SMART_TRADE_LOGO_URL, {
    alias: "smart-trade-logo",
    maxWidth: 720,
    maxHeight: 520,
    quality: 0.9,
  });
}

function cleanFileName(value: string) {
  const safe = value
    .normalize("NFKD")
    .replace(/[^\w\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .slice(0, 80);
  return safe || "nieuwe-klant";
}

function invoiceDeliveryLabel(value: CustomerIntakeData["invoiceDelivery"]) {
  if (value === "mail") return "mail";
  if (value === "post") return "post";
  return "";
}

function directDebitLabel(value: CustomerIntakeData["directDebit"]) {
  if (value === "yes") return "ja";
  if (value === "no") return "nee";
  return "";
}

export function buildCustomerIntakePdf(input: CustomerIntakePdfInput, logo: PdfImageAsset | null) {
  const doc = new jsPDF({
    unit: "mm",
    format: "a4",
    orientation: "portrait",
    compress: true,
  });
  const data = normalizeCustomerIntakeData(input.formData);
  const left = 16;
  const right = 194;
  const contentWidth = right - left;
  const cellGap = 8;
  const cellWidth = (contentWidth - cellGap) / 2;
  let y = 12;

  doc.setFillColor(255, 255, 255);
  doc.rect(0, 0, 210, 297, "F");

  if (logo) {
    doc.addImage(
      logo.dataUrl,
      logo.format,
      left,
      y,
      54,
      37,
      logo.alias,
      "MEDIUM",
    );
  } else {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(20);
    doc.setTextColor(17, 58, 86);
    doc.text("Smart Trade", left, y + 18);
  }

  doc.setFontSize(8.5);
  doc.setTextColor(55, 70, 88);
  doc.setFont("helvetica", "bold");
  doc.text("Smart Trade", right, y + 2, { align: "right" });
  doc.setFont("helvetica", "normal");
  [
    "Pletterij 1A",
    "2211 JT Noordwijkerhout",
    "Nederland",
    "0252 250 260",
    "support@smarttrade.nl",
  ].forEach((line, index) => {
    doc.text(line, right, y + 7 + index * 4.2, { align: "right" });
  });

  y = 55;
  doc.setDrawColor(213, 224, 236);
  doc.line(left, y - 7, right, y - 7);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(19);
  doc.setTextColor(17, 58, 86);
  doc.text("Gegevens nieuwe klanten", left, y);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(102, 117, 137);
  const customerName = input.customerName?.trim() || data.deliveryName || "Smart Trade";
  const nameLines: string[] = doc.splitTextToSize(customerName, contentWidth);
  doc.text(nameLines, left, y + 6);
  y += 17 + (nameLines.length - 1) * 4;

  function ensureSpace(height: number) {
    if (y + height > 272) {
      doc.addPage();
      y = 16;
    }
  }

  function addSection(title: string) {
    doc.setFillColor(235, 243, 252);
    doc.setDrawColor(189, 210, 233);
    doc.rect(left, y, contentWidth, 8, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.5);
    doc.setTextColor(29, 95, 174);
    doc.text(title, left + 3, y + 5.3);
    y += 12;
  }

  function measureCell(cell: FieldCell, width: number) {
    const labelWidth = cell.labelWidth ?? 36;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.8);
    const lines: string[] = doc.splitTextToSize(cell.value, width - labelWidth - 3);
    return { labelWidth, lines, height: 9 + Math.max(0, lines.length - 1) * 4 };
  }

  function addCell(cell: FieldCell, x: number, width: number, layout: ReturnType<typeof measureCell>) {
    const lineY = y + 5;
    const { labelWidth, lines, height } = layout;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.2);
    doc.setTextColor(58, 75, 96);
    doc.text(cell.label, x, lineY);
    doc.setDrawColor(163, 177, 193);
    doc.line(x + labelWidth, y + height - 3.2, x + width, y + height - 3.2);

    if (cell.value) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.8);
      doc.setTextColor(20, 34, 51);
      doc.text(lines, x + labelWidth + 2, lineY - 0.7, { lineHeightFactor: 4 / (8.8 * 25.4 / 72) });
    }
  }

  function addRow(leftCell: FieldCell, rightCell: FieldCell, section?: string) {
    const leftLayout = measureCell(leftCell, cellWidth);
    const rightLayout = measureCell(rightCell, cellWidth);
    const height = Math.max(leftLayout.height, rightLayout.height);
    ensureSpace(height + (section ? 12 : 0));
    if (section) addSection(section);
    addCell(leftCell, left, cellWidth, leftLayout);
    addCell(rightCell, left + cellWidth + cellGap, cellWidth, rightLayout);
    y += height;
  }

  function addFullRow(cell: FieldCell, section?: string) {
    const layout = measureCell(cell, contentWidth);
    ensureSpace(layout.height + (section ? 12 : 0));
    if (section) addSection(section);
    addCell(cell, left, contentWidth, layout);
    y += layout.height;
  }

  addRow(
    { label: "Naam", value: data.deliveryName },
    { label: "Straat", value: data.deliveryStreet },
    "Aflever adres",
  );
  addRow(
    { label: "Nummer", value: data.deliveryNumber },
    { label: "Postcode", value: data.deliveryPostcode },
  );
  addRow(
    { label: "Plaats", value: data.deliveryCity },
    { label: "Telefoonnummer", value: data.phone },
  );
  addRow(
    { label: "Mobiel", value: data.mobile },
    { label: "E-mail algemeen", value: data.generalEmail },
  );
  addFullRow({
    label: "Website",
    value: data.website,
    labelWidth: 24,
  });
  addRow(
    { label: "BTW-nummer", value: data.vatNumber, labelWidth: 27 },
    { label: "KvK-nummer", value: data.chamberOfCommerceNumber, labelWidth: 27 },
  );

  y += 2;
  addRow(
    { label: "Straat", value: data.postalStreet },
    { label: "Nummer", value: data.postalNumber },
    "Post adres *",
  );
  addRow(
    { label: "Postcode", value: data.postalPostcode },
    { label: "Plaats", value: data.postalCity },
  );

  y += 2;
  addRow(
    { label: "Voornaam", value: data.contactFirstName },
    { label: "Achternaam", value: data.contactLastName },
    "Contactpersoon",
  );
  addRow(
    { label: "Telefoonnummer", value: data.contactPhone },
    { label: "E-mail", value: data.contactEmail },
  );

  y += 2;
  addFullRow({
    label: "Factuur per mail / post",
    value: invoiceDeliveryLabel(data.invoiceDelivery),
    labelWidth: 49,
  }, "Administratie");
  addRow(
    { label: "E-mail", value: data.administrationEmail },
    { label: "Telefoon", value: data.administrationPhone },
  );
  addRow(
    { label: "Voornaam", value: data.administrationFirstName },
    { label: "Achternaam", value: data.administrationLastName },
  );
  addFullRow(
    {
      label: "Automatische incasso ja / nee",
      value: directDebitLabel(data.directDebit),
      labelWidth: 55,
    },
  );
  addRow(
    {
      label: "Naam rekeninghouder",
      value: data.directDebitAccountHolder,
      labelWidth: 42,
    },
    {
      label: "IBAN",
      value: data.directDebitBankAccount,
      labelWidth: 15,
    },
  );
  addFullRow({
    label: "Incassomachtiging bevestigd",
    value: data.directDebitConsent === "accepted" ? "ja" : "",
    labelWidth: 55,
  });

  for (let page = 1; page <= doc.getNumberOfPages(); page += 1) {
    doc.setPage(page);
    doc.setFont("helvetica", "normal");
    doc.setDrawColor(213, 224, 236);
    doc.line(left, 277, right, 277);
    doc.setFontSize(7.8);
    doc.setTextColor(98, 114, 133);
    if (page === 1) doc.text("* Indien van toepassing", left, 275);
    doc.text("Smart Trade - branchegerichte software", left, 283);
    doc.text("Pletterij 1A, 2211 JT Noordwijkerhout", right, 283, { align: "right" });
  }

  return { doc, fileName: `Smart-Trade-klantgegevens-${cleanFileName(customerName)}.pdf` };
}

export async function exportCustomerIntakePdf(input: CustomerIntakePdfInput) {
  const { doc, fileName } = buildCustomerIntakePdf(input, await loadLogo());
  doc.save(fileName);
}
