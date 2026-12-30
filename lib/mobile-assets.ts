export type MobileAsset = { name: string; quantity?: number | null; futureStartDate?: string | null };

type MobileWindow = {
  smartTradeAssets?: (owner: string) => Promise<unknown>;
  webkit?: { messageHandlers?: { quoteAssets?: { postMessage: (owner: string) => Promise<unknown> } } };
};

// The two app bridges only expose the current user's display fields for one owner.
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

export function sameQuoteAssets(a: { id: string }[], b: { id: string }[]) {
  const ordered = (items: { id: string }[]) => [...items].sort((x, y) => x.id.localeCompare(y.id));
  return JSON.stringify(ordered(a)) === JSON.stringify(ordered(b));
}
