export type QuoteLayoutKey = "standard" | "compact" | "assets-expansion" | "miscellaneous";

export type QuoteLayoutOption = {
  key: QuoteLayoutKey;
  name: string;
  description: string;
};

export const QUOTE_LAYOUTS: QuoteLayoutOption[] = [
  {
    key: "standard",
    name: "Standaard offerte",
    description: "Volledige offerte met toelichting, prijsopbouw en voorwaarden.",
  },
  {
    key: "compact",
    name: "Compact",
    description: "Korte offerte met de belangrijkste bedragen en minder toelichting.",
  },
  {
    key: "assets-expansion",
    name: "Uitbreidingen",
    description: "Gericht op geselecteerde uitbreidingen vanuit het tabblad Assets.",
  },
  {
    key: "miscellaneous",
    name: "Diversen",
    description: "Offerte voor werkzaamheden en kosten bij Diversen, zonder bestaande abonnementsprijzen.",
  },
];

export function normalizeQuoteLayout(value: unknown): QuoteLayoutKey {
  return QUOTE_LAYOUTS.some((layout) => layout.key === value) ? (value as QuoteLayoutKey) : "standard";
}

export function getQuoteLayout(value: unknown) {
  const key = normalizeQuoteLayout(value);
  return QUOTE_LAYOUTS.find((layout) => layout.key === key) ?? QUOTE_LAYOUTS[0];
}

export function isAssetQuoteLayout(value: unknown) {
  return value === "assets-expansion" || value === "miscellaneous";
}

export function getInitialQuoteLayout(value: unknown, lines: Array<{ group: string }> = [], manuallySelected = false): QuoteLayoutKey {
  if (manuallySelected) return normalizeQuoteLayout(value);
  if (lines.length > 0 && lines.every((line) => line.group === "Diversen")) return "miscellaneous";
  return normalizeQuoteLayout(value);
}
