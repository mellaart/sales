const SMART_TRADE_PACKAGE_NAMES = ["Lite", "Starter", "Basic", "Premium", "Enterprise"];

type PlannerAsset = {
  name?: string | null;
  assetClass?: string | null;
};

function normalizeLabel(value?: string | null) {
  return String(value || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function getSmartTradePackageName(value?: string | null) {
  const name = value?.trimStart() ?? "";
  return SMART_TRADE_PACKAGE_NAMES.find((packageName) =>
    name.toLowerCase().startsWith(`smart trade ${packageName}`.toLowerCase()),
  ) ?? null;
}

function getSmartConnectAssetClass(value?: string | null) {
  const match = value?.match(/\bconnect\b\D*(\d+)\D*connectie/i);
  const connections = match ? Number(match[1]) : Number.NaN;

  if (!Number.isFinite(connections) || connections <= 0) return null;
  return `Smart Connect ${Math.floor(connections)}`;
}

function getPlannerModuleAssetName(value?: string | null) {
  const packageName = getSmartTradePackageName(value);
  if (!packageName) return null;

  const normalizedName = normalizeLabel(value);
  const modulePrefix = `Smart Trade ${packageName} module - `;
  // Keep the administration (and optional numeric suffix) for administration filtering.
  const suffix = value?.match(/\s*\([^()]+\)(?:\s*\(\d+\))?\s*$/)?.[0] ?? "";

  if (normalizedName.includes("digitaal ondertekenen")) {
    return `${modulePrefix}Digitale ondertekening${suffix}`;
  }

  if (normalizedName.includes("suite mkb")) {
    return `${modulePrefix}Suite MKB koppeling${suffix}`;
  }

  return null;
}

export function normalizePlannerAsset<T extends PlannerAsset>(asset: T): T {
  const assetClass = getSmartConnectAssetClass(asset.name) ?? getSmartConnectAssetClass(asset.assetClass);
  const name = getPlannerModuleAssetName(asset.name) ?? asset.name;

  if (!assetClass && name === asset.name) return asset;

  return {
    ...asset,
    assetClass: assetClass ?? asset.assetClass,
    name,
  };
}
