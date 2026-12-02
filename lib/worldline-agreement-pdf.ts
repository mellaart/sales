import {
  defaultTextFieldAppearanceProvider, drawLine, layoutSinglelineText,
  normalizeAppearance, rgb, type PDFDocument, type PDFFont,
} from "pdf-lib";

/** Keep ja/nee in the editable form and strike only ja in its saved appearance. */
export function strikeExistingCustomerYes(pdfDoc: PDFDocument, font: PDFFont) {
  const field = pdfDoc.getForm().getTextField("Bestaande klant");
  field.setText("ja/nee");
  field.acroField.setDefaultAppearance(`0 g /${font.name} 9 Tf`);
  field.updateAppearances(font, (textField, widget, appearanceFont) => {
    // Use the same font size in the widget and the canonical field.
    widget.setDefaultAppearance(textField.acroField.getDefaultAppearance()!);
    const appearance = normalizeAppearance(defaultTextFieldAppearanceProvider(textField, widget, appearanceFont));
    const { width, height } = widget.getRectangle();
    const inset = (widget.getBorderStyle()?.getWidth() ?? 0) + 1;
    const { line } = layoutSinglelineText("ja/nee", {
      alignment: textField.getAlignment(), fontSize: 9, font: appearanceFont,
      bounds: { x: inset, y: inset, width: width - 2 * inset, height: height - 2 * inset },
    });
    return [...appearance.normal, ...drawLine({
      start: { x: line.x, y: line.y + 3 },
      end: { x: line.x + appearanceFont.widthOfTextAtSize("ja", 9), y: line.y + 3 },
      thickness: 0.8, color: rgb(0, 0, 0),
    })];
  });
}
