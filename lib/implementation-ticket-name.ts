/** Use the selected billing order so multi-module deals name the correct module. */
export function getImplementationTicketName(orderReference?: string | null, packageName?: string | null) {
  const clean = (value?: string | null) => (value ?? "").trim()
    .replace(/^Implementatie\b\s*/i, "")
    .replace(/^\((.*)\)$/, "$1")
    .trim();
  const label = clean(orderReference) || clean(packageName);
  return label ? `Implementatie (${label})` : "Implementatie";
}
