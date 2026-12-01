import { packageSwitchClass, normalizeAssetName, type DealAssetPlan } from "@/lib/deal-assets";
import { query, withTransaction } from "@/lib/local-db";
import { fetchWithSmartTradeTimeout, getSmartTradePullConfig, getSmartTradePullHeaders } from "@/lib/smart-trade-pull-test";

export type SwitchAsset = {
  id: number;
  name: string;
  assetClass: number;
  owner: number;
  commissionedAt?: string | null;
  decommissionedAt?: string | null;
  parentAsset?: unknown;
  customFields?: Record<string, unknown>;
};
export type PackageSwitch = {
  relationId: number;
  administrationName: string;
  startDate: string;
  endDate: string;
  plan: DealAssetPlan;
  sources: SwitchAsset[];
  completed?: boolean;
};

export function previousAssetDate(startDate: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !Number.isFinite(Date.parse(startDate))
    || new Date(startDate).toISOString().slice(0, 10) !== startDate) throw new Error("Ongeldige startdatum voor de pakketwissel.");
  const date = new Date(`${startDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}

function administrationOf(asset: SwitchAsset, field: string) {
  const value = asset.customFields?.[field];
  if (typeof value === "string" && value.trim()) return normalizeAssetName(value);
  const match = asset.name.match(/\(([^()]+)\)(?:\s*\(\d+\))?\s*$/);
  return match ? normalizeAssetName(match[1]) : "";
}

export function planPackageSwitch(plan: DealAssetPlan, assets: SwitchAsset[], relationId: number,
  administrationName: string, startDate: string, field: string): PackageSwitch {
  if (!plan.packageSwitch) throw new Error("Pakketwissel ontbreekt.");
  if (plan.warnings.length) throw new Error("Los eerst de onbekende offerteregels van de pakketwissel op.");
  const endDate = previousAssetDate(startDate);
  const { from, to } = plan.packageSwitch;
  const sources: SwitchAsset[] = [];
  const replacements = [];
  let hasLicense = false;
  for (const asset of assets) {
    if (Number(asset.owner) !== relationId || administrationOf(asset, field) !== normalizeAssetName(administrationName)) continue;
    if (asset.decommissionedAt && (!Number.isFinite(Date.parse(asset.decommissionedAt)))) throw new Error(`Ongeldige einddatum bij asset ${asset.id}.`);
    if (asset.decommissionedAt && asset.decommissionedAt.slice(0, 10) < startDate) continue;
    const mapped = packageSwitchClass(from, to, Number(asset.assetClass));
    if (!mapped) {
      if (new RegExp(`^Smart Trade ${from}\\b`, "i").test(asset.name)) throw new Error(`Asset ${asset.id} heeft een onbekende pakketklasse; controleer deze eerst.`);
      continue;
    }
    if (asset.commissionedAt && (!Number.isFinite(Date.parse(asset.commissionedAt)) || asset.commissionedAt.slice(0, 10) >= startDate)) {
      throw new Error(`Asset ${asset.id} start op of na de pakketwissel; controleer de planning eerst.`);
    }
    if (asset.decommissionedAt) throw new Error(`Asset ${asset.id} heeft al een geplande einddatum; controleer deze eerst.`);
    if (asset.parentAsset) throw new Error(`Asset ${asset.id} heeft een bovenliggend asset; deze koppeling moet eerst worden gecontroleerd.`);
    const prefix = new RegExp(`^Smart Trade ${from}\\b`, "i");
    if (!prefix.test(asset.name)) throw new Error(`Pakketnaam en assetklasse van asset ${asset.id} komen niet overeen.`);
    sources.push(asset);
    hasLicense ||= mapped.isLicense;
    replacements.push({ key: `package-replace-${asset.id}`, assetClassId: mapped.assetClassId,
      name: asset.name.replace(prefix, `Smart Trade ${to[0].toUpperCase()}${to.slice(1)}`),
      source: "Pakketwissel: bestaand asset", replacesAssetId: asset.id });
  }
  if (!hasLicense) throw new Error("Geen actieve basislicentie van het huidige pakket gevonden voor deze administratie.");
  // Already-present modules are carried over, not purchased a second time.
  const replacementClasses = new Set(replacements.map(item => item.assetClassId));
  const additions = plan.items.filter(item => item.source !== "Pakketwissel: nieuwe module" || !replacementClasses.has(item.assetClassId));
  return { relationId, administrationName, startDate, endDate, sources,
    plan: { ...plan, items: [...replacements, ...additions] } };
}

async function api(path: string, body?: Record<string, unknown>) {
  const response = await fetchWithSmartTradeTimeout(`${getSmartTradePullConfig("live").baseUrl}${path}`,
    getSmartTradePullHeaders("live", body ? { "content-type": "application/json" } : {}), "live",
    body ? { method: "PUT", body: JSON.stringify(body) } : {});
  const result = await response.json().catch(() => null);
  if (!response.ok) throw new Error(`Smart Trade ${body ? "wijzigen" : "lezen"} mislukt (${response.status}): ${result?.message || "onbekende API-fout"}`);
  return result;
}

export async function getSwitchAssets(relationId: number): Promise<SwitchAsset[]> {
  const assets: SwitchAsset[] = [];
  for (let page = 1; page <= 100; page++) {
    const body = await api(`/assets?owner=${relationId}&onlyRoot=0&per_page=1000&page=${page}`);
    if (!Array.isArray(body?.data)) throw new Error("Smart Trade gaf geen controleerbare assetlijst terug.");
    assets.push(...body.data);
    const pages = Number(body.meta?.pagination?.total_pages);
    if ((Number.isFinite(pages) && page >= pages) || (!pages && body.data.length < 1000)) return assets;
  }
  throw new Error("De volledige assetlijst kon niet worden opgehaald.");
}

export async function readPackageSwitch(dealId: string): Promise<PackageSwitch | null> {
  const { rows } = await query<{ payload: PackageSwitch }>("select payload from public.app_settings where key=$1", [`deal-package-switch:${dealId}`]);
  return rows[0]?.payload ?? null;
}

export async function savePackageSwitch(dealId: string, value: PackageSwitch) {
  // Reserve each source across deals before any external write; keep the snapshot on retries.
  return withTransaction(async client => {
    for (const source of value.sources) {
      const key = `package-switch-source:${source.id}`;
      await client.query("insert into public.app_settings(key,payload) values($1,$2::jsonb) on conflict(key) do nothing", [key, JSON.stringify({ dealId })]);
      const { rows } = await client.query("select payload from public.app_settings where key=$1", [key]);
      if (rows[0]?.payload.dealId !== dealId) throw new Error(`Asset ${source.id} wordt al door een andere pakketwissel verwerkt.`);
    }
    const { rows } = await client.query("insert into public.app_settings(key,payload) values($1,$2::jsonb) on conflict(key) do update set key=excluded.key returning payload",
      [`deal-package-switch:${dealId}`, JSON.stringify(value)]);
    return rows[0].payload as PackageSwitch;
  });
}

export async function finishPackageSwitch(dealId: string, value: PackageSwitch, field: string) {
  // Preflight every source before changing any end dates. Idempotent PUTs can be retried
  // after a timeout; GET verifies each write before the switch is marked complete.
  const current: SwitchAsset[] = [];
  for (const source of value.sources) {
    const asset = (await api(`/assets/${source.id}`))?.data as SwitchAsset | undefined;
    if (!asset || Number(asset.id) !== Number(source.id) || Number(asset.owner) !== value.relationId
      || Number(asset.assetClass) !== Number(source.assetClass)
      || administrationOf(asset, field) !== normalizeAssetName(value.administrationName)) {
      throw new Error(`Bronasset ${source.id} is gewijzigd; de pakketwissel kan niet veilig worden afgerond.`);
    }
    if (asset.decommissionedAt && asset.decommissionedAt.slice(0, 10) !== value.endDate) {
      throw new Error(`Bronasset ${source.id} heeft een afwijkende einddatum; controleer deze eerst.`);
    }
    current.push(asset);
  }
  for (const asset of current) {
    if (asset.decommissionedAt?.slice(0, 10) !== value.endDate) await api(`/assets/${asset.id}`, { decommissionedAt: value.endDate });
    const verified = (await api(`/assets/${asset.id}`))?.data;
    if (verified?.decommissionedAt?.slice(0, 10) !== value.endDate) throw new Error(`Einddatum van asset ${asset.id} kon niet worden bevestigd. Vernieuw en hervat de pakketwissel.`);
  }
  await query("update public.app_settings set payload=jsonb_set(payload,'{completed}','true'::jsonb),updated_at=now() where key=$1", [`deal-package-switch:${dealId}`]);
}

export async function verifySwitchTargets(value: PackageSwitch,
  creations: Array<{ plan_key: string; status: string; smart_trade_asset_id: number | null }>, field: string) {
  for (const item of value.plan.items) {
    const creation = creations.find(row => row.plan_key === item.key && row.status === "created" && row.smart_trade_asset_id);
    if (!creation) throw new Error("Nog niet alle nieuwe assets zijn bevestigd; bestaande assets blijven ongewijzigd.");
    const asset = (await api(`/assets/${creation.smart_trade_asset_id}`))?.data as SwitchAsset | undefined;
    if (!asset || Number(asset.id) !== Number(creation.smart_trade_asset_id) || Number(asset.owner) !== value.relationId
      || Number(asset.assetClass) !== item.assetClassId || asset.commissionedAt?.slice(0, 10) !== value.startDate
      || asset.decommissionedAt || administrationOf(asset, field) !== normalizeAssetName(value.administrationName)) {
      throw new Error(`Nieuw asset ${creation.smart_trade_asset_id} komt niet overeen met de pakketwissel. Bestaande assets worden niet verder gewijzigd.`);
    }
  }
}
