import { createHash } from "node:crypto";
import { loadAssetPreviews } from "@/lib/smart-trade-api";

const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
type Versions = Record<string, string>;
type Preview = Awaited<ReturnType<typeof loadAssetPreviews>>[number];
type Snapshot = { entries: (Preview & { version: string })[]; cursor: string; until: number };
const history = new Map<string, Versions>();
let snapshot: Snapshot | undefined;
let updating: Promise<void> | undefined;
let retryAfter = 0;

// Only promote a fully paginated scan. A failed refresh must never erase the
// last good copy on a phone. Devices can recover across server restarts by ID.
export function currentAssets() {
  if (snapshot && Date.now() < snapshot.until) return snapshot;
  if (Date.now() < retryAfter) throw new Error("Assets tijdelijk niet beschikbaar.");
  updating ??= loadAssetPreviews().then(rows => {
    const entries = rows.map(row => ({ ...row, version: digest(row).slice(0, 32) }));
    const versions = Object.fromEntries(entries.map(row => [row.id, row.version]));
    const cursor = digest(versions);
    history.set(cursor, versions);
    if (history.size > 16) history.delete(history.keys().next().value!);
    snapshot = { entries, cursor, until: Date.now() + 600_000 };
  }).catch(() => {
    retryAfter = Date.now() + 30_000;
  }).finally(() => { updating = undefined; });
  return null;
}

export function assetChanges(current: Snapshot, cursor: string, fallback?: Versions) {
  if (cursor === current.cursor) return { cursor, updated: [], removed: [] };
  const known = cursor ? history.get(cursor) ?? fallback : {};
  if (!known) return { needVersions: true };
  const missing = new Set(Object.keys(known));
  const updated = current.entries.filter(entry => {
    missing.delete(entry.id);
    return known[entry.id] !== entry.version;
  });
  return { cursor: current.cursor, updated, removed: [...missing] };
}
