import { normalizePlannerAsset } from "./planner-asset";

type MobileAsset = {
  id?: string;
  name: string;
  quantity?: number | null;
  futureStartDate?: string | null;
  assetClassId?: string | null;
  assetClass?: string | null;
  connections?: number | null;
};

type MobileWindow = {
  smartTradeAssets?: (owner: string) => Promise<unknown>;
  Trade?: unknown;
  webkit?: { messageHandlers?: { quoteAssets?: { postMessage: (owner: string) => Promise<unknown> }; quoteForm?: unknown } };
};

export function hasMobilePortal() {
  const app = window as MobileWindow;
  return Boolean(app.smartTradeAssets || app.Trade || app.webkit?.messageHandlers?.quoteAssets || app.webkit?.messageHandlers?.quoteForm);
}

export async function mobileAssets(owner: string): Promise<MobileAsset[] | null> {
  const app = window as MobileWindow;
  try {
    const rows = await (app.smartTradeAssets
      ? app.smartTradeAssets(String(owner))
      : app.webkit?.messageHandlers?.quoteAssets?.postMessage(String(owner)));
    return Array.isArray(rows) && rows.every(row => typeof row?.name === "string") ? rows : null;
  } catch {
    return null;
  }
}

// A missing snapshot is different from an owner with zero assets. Never fall
// back to a live lookup on mobile, even while the initial sync is running.
export async function localQuoteAssets(owner: string, current: () => boolean) {
  for (let attempt = 0; attempt < 60 && current(); attempt++) {
    const rows = await mobileAssets(owner);
    if (rows !== null) return rows.map((row, i) => normalizePlannerAsset({
      ...row, id: row.id ?? 'legacy-' + i, assetClass: row.assetClass ?? null,
      description: null, serialNumber: null, modules: [],
    }));
    if (!current()) break;
    await new Promise(resolve => setTimeout(resolve, Math.min(3000, 300 * (attempt + 1))));
  }
  throw new Error("De lokale assets zijn nog niet beschikbaar. Controleer de synchronisatie en je toegangsrechten.");
}

type QuoteAsset = MobileAsset & { id: string; description?: string | null };

export function sameLocalAssets(saved: QuoteAsset[], actual: QuoteAsset[]) {
  // Previous builds omitted IDs. Compare the multiset of fields they knew.
  // If live data supplies new class information, show it before committing.
  const legacy = saved.some(row => row.id.startsWith("legacy-"));
  const keys = (rows: QuoteAsset[]) => rows.map(row => JSON.stringify([
    legacy ? null : row.id, row.name, row.quantity ?? 1, row.futureStartDate ?? null,
    row.assetClassId ?? null, row.assetClass ?? null,
    row.connections ?? (Number(row.description?.match(/smart\s*connect\D*(\d+)/i)?.[1]) || null),
  ])).sort();
  return JSON.stringify(keys(saved)) === JSON.stringify(keys(actual));
}

export function sameQuoteAssets(a: { id: string }[], b: { id: string }[]) {
  const ordered = (items: { id: string }[]) => [...items].sort((x, y) => x.id.localeCompare(y.id));
  return JSON.stringify(ordered(a)) === JSON.stringify(ordered(b));
}
