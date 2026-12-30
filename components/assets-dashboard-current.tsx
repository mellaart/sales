"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { hasMobilePortal, localQuoteAssets, sameLocalAssets, sameQuoteAssets } from "@/lib/mobile-assets";
import { useRouter } from "next/navigation";
import { Boxes, Building2, ChevronRight, FileText, Hash, Mail, MapPin, Search, Sparkles, Trash2, UserRound } from "lucide-react";
import { getPackageAdministrationNames, getAdministrationAssets } from "@/lib/asset-administrations";
import { PendingAttachmentPicker } from "@/components/deal-attachments";
import { uploadDealAttachments, type PendingDealAttachment } from "@/lib/deal-attachments";
import AssetsSection from "@/components/assets-section";
import { NumberStepper } from "@/components/number-stepper";
import { useAuth } from "@/components/auth-provider";
import { usePricingConfig } from "@/components/pricing-provider";
import { StatusPill } from "@/components/ui";
import { INSPECTION_ADMINISTRATION_ARTICLES, getInspectionAdministrationLines, getAdministrationNames } from "@/lib/inspection-administrations";
import { EXTRA_ADMINISTRATION_ARTICLES, EXTRA_ADMINISTRATION_MONTHLY_PRICES, getExtraAdministrationLines } from "@/lib/extra-administrations";
import { getInitialQuoteLayout } from "@/lib/quote-layouts";
import { isMiscellaneousOnly, getAssetExpansionTotals } from "@/lib/asset-expansions";
import { createDealWithFallback } from "@/lib/deal-storage";
import { getTravelCostQuoteForPostcode, normalizePostcodePrefix, type EditablePricingConfig } from "@/lib/price-config";
import {
  MODULES,
  PACKAGES,
  calculatePricing,
  euro,
  getEffectiveModuleConfig,
  getMinimumPackageForPaidModules,
  getRequiredModuleQuantities,
  type ModuleConfig,
  type PackageConfig,
} from "@/lib/pricing";
import { type AssetExpansionLine, getSupabaseClient, getUserDisplayName } from "@/lib/supabase";
import styles from "./assets-dashboard.module.css";
import { WorldlineQuoteFields } from "./worldline-quote-fields";
import { defaultWorldlineQuote, getWorldlineQuoteLines, getWorldlineQuoteGuidance, isWorldlineQuoteValid } from "@/lib/worldline-quote";

const SMART_TRADE_ASSET_PREFIX = "Smart Trade ";
const SMART_TRADE_PACKAGE_NAMES = ["Lite", "Starter", "Basic", "Premium", "Enterprise"];
const NO_PACKAGE_SWITCH_MODULE_KEYS = new Set(["mailchimp", "postnl", "suiteMkb", "powerbi", "leverschema"]);
const SERVICE_COST_OPTIONS: Array<{
  key: NonNullable<AssetExpansionLine["serviceCostKey"]>;
  name: string;
  assetClassIds: string[];
}> = [
  { key: "ccv", name: "CCV servicekosten", assetClassIds: ["114"] },
  { key: "worldline", name: "Worldline servicekosten", assetClassIds: ["113", "401"] },
];
const MODULE_DEPENDENCIES: Record<string, string[]> = {
  suiteMkb: ["rapportage"],
  partijregistratie: ["terrein", "voorraad"],
  hoveniersapp: ["ticketing"],
};
type RelationOption = {
  id: string;
  name: string;
  email: string | null;
  debtorNumber: string | number | null;
  postcode: string | null;
};

type RelationDetailResponse = {
  relation?: {
    postcode?: unknown;
  } | null;
};

type PrimaryContactResponse = {
  primaryContact?: {
    name?: unknown;
  } | null;
};

type AssetModule = {
  id: string;
  name: string;
  code?: string | null;
  startsAt: string | null;
  endsAt: string | null;
  active: boolean;
};

type AssetRecord = {
  id: string;
  name: string;
  assetClassId?: string | null;
  assetClass: string | null;
  description: string | null;
  serialNumber: string | null;
  connections?: number | null;
  quantity?: number | null;
  modules: AssetModule[];
  futureStartDate?: string | null;
  contractPricing?: { monthly: number | null; agreementCount: number };
};

async function fetchQuoteAssets(relationId: string, pinQuote: boolean): Promise<AssetRecord[]> {
  const params = new URLSearchParams({ relationId });
  if (!pinQuote) params.set("includeFuture", "true");
  const response = await fetch(`/api/smart-trade/assets/by-relation?${params}`, { cache: "no-store" });
  const json = await response.json();
  if (!response.ok || !Array.isArray(json?.assets)) throw new Error(json?.error || "Assets controleren mislukt.");
  return json.assets;
}

type AssetClassTotal = {
  key: string;
  label: string;
  quantity: number;
  latestAsset: AssetRecord;
};

function normalizeLabel(value: string | null | undefined) {
  return String(value || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/&/g, " en ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function startsWithPrefix(value: string, prefix: string) {
  return value.trimStart().toLowerCase().startsWith(prefix.toLowerCase());
}

function isSmartTradeAsset(asset: AssetRecord) {
  return startsWithPrefix(asset.name, SMART_TRADE_ASSET_PREFIX);
}

function getServiceCostOptionForAsset(asset: AssetRecord) {
  const assetClassId = asset.assetClassId?.trim();
  if (assetClassId) {
    const optionByAssetClass = SERVICE_COST_OPTIONS.find((option) => option.assetClassIds.includes(assetClassId));
    if (optionByAssetClass) return optionByAssetClass;
  }

  return SERVICE_COST_OPTIONS.find((option) => startsWithPrefix(asset.name, option.name)) ?? null;
}

function isServiceCostAsset(asset: AssetRecord) {
  return getServiceCostOptionForAsset(asset) !== null;
}

function getSmartTradePackageName(asset: AssetRecord) {
  const assetName = asset.name.trimStart();
  return SMART_TRADE_PACKAGE_NAMES.find((packageName) =>
    assetName.startsWith(`${SMART_TRADE_ASSET_PREFIX}${packageName}`),
  ) ?? null;
}

function getAssetIdNumber(asset: AssetRecord) {
  const directNumber = Number(asset.id);
  if (Number.isFinite(directNumber)) return directNumber;

  const matches = String(asset.id).match(/\d+/g);
  const lastMatch = matches ? matches[matches.length - 1] : null;
  const fallbackNumber = lastMatch ? Number(lastMatch) : Number.NaN;

  return Number.isFinite(fallbackNumber) ? fallbackNumber : null;
}

function hasHigherAssetId(candidate: AssetRecord, current: AssetRecord) {
  const candidateNumber = getAssetIdNumber(candidate);
  const currentNumber = getAssetIdNumber(current);

  if (candidateNumber !== null && currentNumber !== null) return candidateNumber > currentNumber;
  return candidate.id.localeCompare(current.id, undefined, { numeric: true }) > 0;
}

function getVisibleAssets(allAssets: AssetRecord[]) {
  const extraOptionAssets: AssetRecord[] = [];
  const packageAssets = new Map<string, AssetRecord[]>();

  for (const asset of allAssets) {
    if (isSmartTradeAsset(asset)) {
      const packageName = getSmartTradePackageName(asset);
      if (packageName) {
        const packageGroup = packageAssets.get(packageName) ?? [];
        packageGroup.push(asset);
        packageAssets.set(packageName, packageGroup);
        continue;
      }

      extraOptionAssets.push(asset);
      continue;
    }

    if (isServiceCostAsset(asset)) extraOptionAssets.push(asset);
  }

  let newestPackageAssets: AssetRecord[] = [];
  let newestPackageMaxAsset: AssetRecord | null = null;

  for (const packageGroup of packageAssets.values()) {
    const packageMaxAsset = packageGroup.reduce((newest, asset) =>
      hasHigherAssetId(asset, newest) ? asset : newest,
    );

    if (!newestPackageMaxAsset || hasHigherAssetId(packageMaxAsset, newestPackageMaxAsset)) {
      newestPackageMaxAsset = packageMaxAsset;
      newestPackageAssets = packageGroup;
    }
  }

  return [...newestPackageAssets, ...extraOptionAssets].sort((left, right) =>
    left.name.localeCompare(right.name),
  );
}

function getVisibleFutureAssets(assets: AssetRecord[]) {
  return assets
    .filter((asset) => asset.futureStartDate && (isSmartTradeAsset(asset) || isServiceCostAsset(asset)))
    .sort((left, right) => left.futureStartDate!.localeCompare(right.futureStartDate!) || left.name.localeCompare(right.name));
}

function getAssetQuantity(asset: AssetRecord) {
  const quantity = Number(asset.quantity ?? 1);
  return Number.isFinite(quantity) && quantity > 0 ? quantity : 1;
}

function getAssetClassLabel(asset: AssetRecord) {
  const assetClass = asset.assetClass?.trim();
  return assetClass || getServiceCostOptionForAsset(asset)?.name || asset.name;
}

function getAssetClassTotals(assets: AssetRecord[]) {
  const totalsByKey = new Map<string, AssetClassTotal>();

  for (const asset of assets) {
    const label = getAssetClassLabel(asset);
    const key = label.toLowerCase();
    const quantity = getAssetQuantity(asset);
    const existing = totalsByKey.get(key);

    if (!existing) {
      totalsByKey.set(key, { key, label, quantity, latestAsset: asset });
      continue;
    }

    existing.quantity += quantity;
    if (hasHigherAssetId(asset, existing.latestAsset)) existing.latestAsset = asset;
  }

  return Array.from(totalsByKey.values()).sort((left, right) => left.label.localeCompare(right.label));
}

function hasSupportAsset(assets: AssetRecord[]) {
  return assets.some((asset) => asset.name.toLowerCase().includes("support"));
}

function getScheduledSupportDate(futureAssets: AssetRecord[]) {
  const support = futureAssets.find((asset) => {
    const packageName = getSmartTradePackageName(asset);
    if (!packageName) return false;
    const packagePrefix = `${SMART_TRADE_ASSET_PREFIX}${packageName}`;
    const assetType = asset.name.trimStart().slice(packagePrefix.length).trim();
    return /^supportcontract(?:\s*\([^()]+\))*$/i.test(assetType);
  });
  return support?.futureStartDate ?? null;
}

function isExtraUserLicenseAsset(asset: AssetRecord, packageName: string) {
  const assetName = asset.name.trimStart().toLowerCase();
  const packagePrefix = `${SMART_TRADE_ASSET_PREFIX}${packageName}`.toLowerCase();

  return (
    assetName.startsWith(packagePrefix) &&
    assetName.includes("licentie") &&
    assetName.includes("extra gebruiker") &&
    !assetName.includes("support")
  );
}

function getExtraUserLicenseCount(assets: AssetRecord[], packageName: string | null) {
  if (!packageName) return 0;

  return assets.reduce((sum, asset) => {
    if (!isExtraUserLicenseAsset(asset, packageName)) return sum;
    return sum + getAssetQuantity(asset);
  }, 0);
}

function formatAssetQuantity(quantity: number) {
  return quantity === 1 ? "1 asset" : `${quantity} assets`;
}

function formatConnectionCount(count: number) {
  return count === 1 ? "1 connectie" : `${count} connecties`;
}

function getSmartConnectConnectionsFromText(value?: string | null) {
  const match = value?.match(/smart\s*connect\D*(\d+)/i);
  const connections = match ? Number(match[1]) : Number.NaN;
  return Number.isFinite(connections) && connections > 0 ? Math.floor(connections) : null;
}

function getSmartConnectConnectionsFromAsset(asset: AssetRecord) {
  return (
    getSmartConnectConnectionsFromText(asset.name) ??
    getSmartConnectConnectionsFromText(asset.assetClass) ??
    asset.connections ?? getSmartConnectConnectionsFromText(asset.description)
  );
}

function getSmartConnectRows(assets: AssetRecord[]) {
  const rowsByConnections = new Map<number, { key: string; connections: number; quantity: number; totalConnections: number }>();

  for (const asset of assets) {
    const connections = getSmartConnectConnectionsFromAsset(asset);
    if (!connections) continue;

    const quantity = getAssetQuantity(asset);
    const existing = rowsByConnections.get(connections);

    if (!existing) {
      rowsByConnections.set(connections, {
        key: String(connections),
        connections,
        quantity,
        totalConnections: quantity * connections,
      });
      continue;
    }

    existing.quantity += quantity;
    existing.totalConnections += quantity * connections;
  }

  return Array.from(rowsByConnections.values()).sort((left, right) => left.connections - right.connections);
}

function getSmartConnectPricing(
  connectionCount: number,
  smartConnectTiers: Array<{ connections: number; monthlyPrice: number }>,
  extraConnectionPrice: number,
) {
  const safeConnectionCount = Math.max(0, Math.floor(connectionCount));

  if (safeConnectionCount === 0) {
    return { connectionCount: 0, baseTier: null, extraConnections: 0, extraMonthly: 0, monthlyTotal: 0 };
  }

  const baseTier = smartConnectTiers.find((tier) => safeConnectionCount <= tier.connections)
    ?? smartConnectTiers[smartConnectTiers.length - 1];
  const extraConnections = Math.max(0, safeConnectionCount - smartConnectTiers[smartConnectTiers.length - 1].connections);
  const extraMonthly = extraConnections * extraConnectionPrice;

  return {
    connectionCount: safeConnectionCount,
    baseTier,
    extraConnections,
    extraMonthly,
    monthlyTotal: baseTier.monthlyPrice + extraMonthly,
  };
}

function getInitialServiceCostQuantities() {
  return SERVICE_COST_OPTIONS.reduce<Record<string, number>>((quantities, option) => {
    quantities[option.key] = 0;
    return quantities;
  }, {});
}

function getServiceCostCounts(assets: AssetRecord[]) {
  return assets.reduce<Record<string, number>>((counts, asset) => {
    const option = getServiceCostOptionForAsset(asset);
    if (!option) return counts;

    counts[option.key] = (counts[option.key] ?? 0) + getAssetQuantity(asset);
    return counts;
  }, getInitialServiceCostQuantities());
}

function getCustomerPortalKeysFromAssets(
  assets: AssetRecord[],
  customerPortalOptions: Array<{ key: string; name: string }>,
) {
  const optionKeys = new Set<string>();

  for (const asset of assets) {
    const assetName = normalizeLabel(asset.name);
    const assetClass = normalizeLabel(asset.assetClass);
    const combined = `${assetName} ${assetClass}`;

    if (!combined.includes("klantportaal")) continue;

    for (const option of customerPortalOptions) {
      if (combined.includes(normalizeLabel(option.name))) optionKeys.add(option.key);
    }
  }

  return customerPortalOptions.filter((option) => optionKeys.has(option.key)).map((option) => option.key);
}

function getSortedModuleKeys(moduleKeys: string[], modules: ModuleConfig[] = MODULES) {
  const moduleOrder = new Map(modules.map((module, index) => [module.key, index]));
  return Array.from(new Set(moduleKeys)).sort(
    (left, right) => (moduleOrder.get(left) ?? 0) - (moduleOrder.get(right) ?? 0),
  );
}

function getAssetModuleKeys(asset: AssetRecord, modules: ModuleConfig[]) {
  if (!isSmartTradeAsset(asset) || !asset.name.toLowerCase().includes(" module - ")) return [];

  const assetName = normalizeLabel(asset.name);
  return modules.filter((moduleConfig) => assetName.includes(normalizeLabel(moduleConfig.name))).map((moduleConfig) => moduleConfig.key);
}

function getModuleKeysFromAssets(assets: AssetRecord[], modules: ModuleConfig[] = MODULES) {
  return getSortedModuleKeys(assets.flatMap((asset) => getAssetModuleKeys(asset, modules)), modules);
}

function getScheduledModuleDates(assets: AssetRecord[], modules: ModuleConfig[], currentModuleKeys: string[]) {
  const startDates = new Map<string, string>();
  for (const asset of assets) {
    if (!asset.futureStartDate) continue;

    for (const key of getAssetModuleKeys(asset, modules)) {
      if (currentModuleKeys.includes(key)) continue;
      const previousStartDate = startDates.get(key);
      if (!previousStartDate || asset.futureStartDate < previousStartDate) startDates.set(key, asset.futureStartDate);
    }
  }
  return startDates;
}

function getModulesByKeys(moduleKeys: string[], modules: ModuleConfig[] = MODULES) {
  return modules.filter((moduleConfig) => moduleKeys.includes(moduleConfig.key));
}

function getEffectiveModulesByKeys(moduleKeys: string[], modules: ModuleConfig[] = MODULES) {
  const quantities = getRequiredModuleQuantities(
    Object.fromEntries(moduleKeys.map((moduleKey) => [moduleKey, 1])),
  );

  return getModulesByKeys(moduleKeys, modules).map((moduleConfig) => getEffectiveModuleConfig(moduleConfig, quantities));
}

function getModuleName(moduleKey: string, modules: ModuleConfig[] = MODULES) {
  return modules.find((moduleConfig) => moduleConfig.key === moduleKey)?.name ?? moduleKey;
}

function applyModuleDependencies(moduleKeys: string[]) {
  const expandedKeys = new Set(moduleKeys);
  let changed = true;

  while (changed) {
    changed = false;

    for (const moduleKey of Array.from(expandedKeys)) {
      for (const requiredKey of MODULE_DEPENDENCIES[moduleKey] ?? []) {
        if (!expandedKeys.has(requiredKey)) {
          expandedKeys.add(requiredKey);
          changed = true;
        }
      }
    }
  }

  return getSortedModuleKeys(Array.from(expandedKeys));
}

function removeModuleAndDependents(moduleKey: string, moduleKeys: string[]) {
  const remainingKeys = new Set(moduleKeys);
  const queue = [moduleKey];

  while (queue.length > 0) {
    const nextKey = queue.shift();
    if (!nextKey || !remainingKeys.delete(nextKey)) continue;

    for (const [dependentKey, requiredKeys] of Object.entries(MODULE_DEPENDENCIES)) {
      if (requiredKeys.includes(nextKey)) queue.push(dependentKey);
    }
  }

  return getSortedModuleKeys(Array.from(remainingKeys));
}

function getPackageRelevantModules(moduleKeys: string[], modules: ModuleConfig[] = MODULES) {
  return getEffectiveModulesByKeys(moduleKeys, modules).filter(
    (moduleConfig) => moduleConfig.monthlyPrice > 0 && !moduleConfig.noPackageSwitch && !NO_PACKAGE_SWITCH_MODULE_KEYS.has(moduleConfig.key),
  );
}

function getPackageRelevantModuleCount(moduleKeys: string[], modules: ModuleConfig[] = MODULES) {
  return getPackageRelevantModules(moduleKeys, modules).length;
}

function getModuleMonthlyForPackage(moduleKeys: string[], packageConfig: PackageConfig, modules: ModuleConfig[] = MODULES) {
  const paidModules = getEffectiveModulesByKeys(moduleKeys, modules).filter((moduleConfig) => moduleConfig.monthlyPrice > 0);
  const grossModuleMonthly = paidModules.reduce(
    (sum, moduleConfig) => sum + moduleConfig.monthlyPrice,
    0,
  );
  const includedModuleDiscount = paidModules
    .slice()
    .sort((left, right) => right.monthlyPrice - left.monthlyPrice)
    .slice(0, packageConfig.includedModules)
    .reduce((sum, moduleConfig) => sum + moduleConfig.monthlyPrice, 0);

  return Math.max(0, grossModuleMonthly - includedModuleDiscount);
}

function getIncludedModuleKeysForPackage(
  moduleKeys: string[],
  packageConfig: PackageConfig,
  modules: ModuleConfig[] = MODULES,
) {
  return getEffectiveModulesByKeys(moduleKeys, modules)
    .filter((moduleConfig) => moduleConfig.monthlyPrice > 0)
    .slice()
    .sort((left, right) => right.monthlyPrice - left.monthlyPrice || left.name.localeCompare(right.name, "nl"))
    .slice(0, packageConfig.includedModules)
    .map((moduleConfig) => moduleConfig.key);
}

function formatImplementationBasis(cost: number) {
  if (cost === 360) return "halve dag";
  if (cost === 720) return "hele dag";
  if (cost === 1440) return "2 dagen";
  if (cost === 400) return "setup";
  if (cost === 0) return "geen setup";
  return "setup";
}

function isSameModuleSelection(left: string[], right: string[]) {
  const sortedLeft = getSortedModuleKeys(left);
  const sortedRight = getSortedModuleKeys(right);
  return sortedLeft.length === sortedRight.length && sortedLeft.every((key, index) => key === sortedRight[index]);
}

function formatModuleList(modules: ModuleConfig[]) {
  if (modules.length === 0) return "Geen modules";
  return modules.map((moduleConfig) => moduleConfig.name).join(", ");
}

function getPackageIndex(packageConfig: PackageConfig, packages: PackageConfig[] = PACKAGES) {
  return packages.findIndex((candidate) => candidate.key === packageConfig.key);
}

function getModuleRuleNotes(moduleConfig: ModuleConfig, modules: ModuleConfig[] = MODULES) {
  const notes: string[] = [];
  const dependencies = MODULE_DEPENDENCIES[moduleConfig.key] ?? [];

  if (moduleConfig.noPackageSwitch || NO_PACKAGE_SWITCH_MODULE_KEYS.has(moduleConfig.key)) notes.push("Geen pakketwissel nodig");
  if (moduleConfig.dependencyNote) notes.push(moduleConfig.dependencyNote);
  if (!moduleConfig.dependencyNote && dependencies.length > 0) {
    notes.push(`Vereist: ${dependencies.map((moduleKey) => getModuleName(moduleKey, modules)).join(", ")}`);
  }

  return notes;
}

function getSafeQuantity(value: string | number) {
  return Math.max(0, Math.floor(Number(value || 0)));
}

function formatAssetClassIds(assetClassIds: string[]) {
  return assetClassIds.length === 1 ? `asset_class ${assetClassIds[0]}` : `asset_classes ${assetClassIds.join(", ")}`;
}

function formatLineAmount(line: AssetExpansionLine) {
  const suffix = line.cadence === "monthly" ? " p/m" : line.cadence === "annual" ? " p/j" : "";
  return `${euro.format(line.amount)}${suffix}`;
}

function formatDays(days: number) {
  const roundedDays = Math.round(days * 100) / 100;
  const label = roundedDays === 1 ? "dag" : "dagen";
  return `${new Intl.NumberFormat("nl-NL", { maximumFractionDigits: 2 }).format(roundedDays)} ${label}`;
}

function parseEuroInput(value: string) {
  const sanitized = value.replace(/[^0-9,.-]/g, "").trim();
  if (!sanitized) return 0;

  const normalized = sanitized.includes(",")
    ? sanitized.replace(/\./g, "").replace(",", ".")
    : sanitized;
  const amount = Number(normalized);

  return Number.isFinite(amount) ? Math.max(0, Math.round(amount * 100) / 100) : 0;
}

function formatMiscellaneousOfferText(value: string) {
  return value
    .split(/\r?\n/)
    .map((line) => line
      .trim()
      .replace(/\*\*/g, "")
      .replace(/\\$/, "")
      .replace(/^-\s+/, "• "))
    .join("\n")
    .trim();
}

function buildAssetDealNotes(relation: RelationOption, lines: AssetExpansionLine[]) {
  return [
    `Assets-uitbreiding voor ${relation.name}.`,
    "",
    ...lines.map((line) => `${line.quantity}x ${line.label} - ${formatLineAmount(line)}${line.note ? ` (${line.note})` : ""}`),
  ].join("\n");
}

// Price every administration independently so one administration's newer package
// cannot hide another one's assets. Selection only scopes the offered expansion.
function getRelationCurrentPrices(assets: AssetRecord[], config: EditablePricingConfig) {
  const pricedAssets = assets.filter((asset) => isSmartTradeAsset(asset) || isServiceCostAsset(asset));
  const hasContractPrices = pricedAssets.length > 0
    && pricedAssets.some((asset) => (asset.contractPricing?.agreementCount ?? 0) > 0)
    && pricedAssets.every((asset) => typeof asset.contractPricing?.monthly === "number" && Number.isFinite(asset.contractPricing.monthly));
  if (hasContractPrices) {
    let packageMonthly = 0, customerPortalMonthly = 0, smartConnectMonthly = 0, annual = 0;
    for (const asset of pricedAssets) {
      const monthly = asset.contractPricing!.monthly!;
      if (isServiceCostAsset(asset)) annual += monthly * 12;
      else if (normalizeLabel(`${asset.name} ${asset.assetClass}`).includes("klantportaal")) customerPortalMonthly += monthly;
      else if (!normalizeLabel(asset.name).includes("suite mkb") && getSmartConnectConnectionsFromAsset(asset)) smartConnectMonthly += monthly;
      else packageMonthly += monthly;
    }
    const round = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;
    return { packageMonthly: round(packageMonthly), customerPortalMonthly: round(customerPortalMonthly),
      smartConnectMonthly: round(smartConnectMonthly), monthly: round(packageMonthly + customerPortalMonthly + smartConnectMonthly),
      annual: round(annual), source: "contracts" as const };
  }
  const groups = new Map<string, AssetRecord[]>();
  const hasMultipleAdministrations = getPackageAdministrationNames(assets).length > 1;
  for (const asset of assets) {
    const key = hasMultipleAdministrations
      ? (getAdministrationNames([asset])[0] ?? "").toLocaleLowerCase("nl-NL")
      : "";
    const group = groups.get(key) ?? [];
    group.push(asset);
    groups.set(key, group);
  }

  let packageMonthly = 0;
  let customerPortalMonthly = 0;
  for (const group of groups.values()) {
    const visible = getVisibleAssets(group);
    const packageName = visible.map(getSmartTradePackageName).find(Boolean);
    const pkg = config.packages.find((candidate) => candidate.name === packageName);
    if (pkg) {
      const extraUsers = getExtraUserLicenseCount(visible, pkg.name);
      const moduleKeys = applyModuleDependencies(getModuleKeysFromAssets(visible, config.modules));
      packageMonthly += pkg.licenseFirst + extraUsers * pkg.licenseExtra
        + (hasSupportAsset(visible) ? pkg.supportFirst + extraUsers * pkg.supportExtra : 0)
        + getModuleMonthlyForPackage(moduleKeys, pkg, config.modules);
    }
    const portalKeys = getCustomerPortalKeysFromAssets(visible, config.customerPortalOptions);
    customerPortalMonthly += config.customerPortalOptions
      .filter((option) => portalKeys.includes(option.key))
      .reduce((sum, option) => sum + option.monthlyPrice, 0);
  }

  const smartConnectMonthly = getSmartConnectRows(assets).reduce((sum, row) =>
    sum + row.quantity * getSmartConnectPricing(
      row.connections, config.smartConnectTiers, config.smartConnectExtraConnectionPrice,
    ).monthlyTotal, 0);
  const serviceCounts = getServiceCostCounts(assets);
  const annual = config.serviceCostOptions.reduce((sum, option) =>
    sum + (serviceCounts[option.key] ?? 0) * option.annualPrice, 0);
  return { packageMonthly, customerPortalMonthly, smartConnectMonthly,
    monthly: packageMonthly + customerPortalMonthly + smartConnectMonthly, annual, source: "catalog" as const };
}

export default function AssetsDashboardCurrent({ pinQuote = false }: { pinQuote?: boolean }) {
  const router = useRouter();
  const { user, profile, role } = useAuth();
  const canRemoveModuleSetup = role === "admin";
  const { pricingConfig } = usePricingConfig();
  const packages = pricingConfig.packages;
  const modules = pricingConfig.modules;
  const supabase = getSupabaseClient();
  const [query, setQuery] = useState("");
  const [relations, setRelations] = useState<RelationOption[]>([]);
  const [selectedRelation, setSelectedRelation] = useState<RelationOption | null>(null);
  const [selectedAdministration, setSelectedAdministration] = useState("");
  const relationRequestRef = useRef(0);
  const [usingLocalAssets, setUsingLocalAssets] = useState(false);
  const [assetsReady, setAssetsReady] = useState(false);
  const [assets, setAssets] = useState<AssetRecord[]>([]);
  const [searchStatus, setSearchStatus] = useState("");
  const [assetStatus, setAssetStatus] = useState("");
  const [searching, setSearching] = useState(false);
  const [loadingAssets, setLoadingAssets] = useState(false);
  const [extraAdministrations, setExtraAdministrations] = useState(0);
  const [inspectionAdministration, setInspectionAdministration] = useState(false);
  const [selectedInspectionName, setSelectedInspectionName] = useState("");
  const [extraUsersToOffer, setExtraUsersToOffer] = useState(0);
  const [chauffeurExtraUsersToOffer, setChauffeurExtraUsersToOffer] = useState(0);
  const [includeMissingSupportOffer, setIncludeMissingSupportOffer] = useState(false);
  const [selectedModuleKeys, setSelectedModuleKeys] = useState<string[]>([]);
  const [removedModuleSetupKeys, setRemovedModuleSetupKeys] = useState<string[]>([]);
  const [allowPackageDowngrade, setAllowPackageDowngrade] = useState(false);
  const [selectedCustomerPortalOptionKeys, setSelectedCustomerPortalOptionKeys] = useState<string[]>([]);
  const [smartConnectConnections, setSmartConnectConnections] = useState(0);
  const [serviceCostQuantities, setServiceCostQuantities] = useState<Record<string, number>>(getInitialServiceCostQuantities);
  const [includeTravelCosts, setIncludeTravelCosts] = useState(true);
  const [travelPostcodePrefix, setTravelPostcodePrefix] = useState("");
  const [loadingRelationPostcode, setLoadingRelationPostcode] = useState(false);
  const travelPostcodeManuallyEditedRef = useRef(false);
  const [dealContactName, setDealContactName] = useState("");
  const [contactPersonStatus, setContactPersonStatus] = useState("");
  const [loadingContactPerson, setLoadingContactPerson] = useState(false);
  const [worldlineQuote, setWorldlineQuote] = useState(defaultWorldlineQuote);
  const [offerGuidance, setOfferGuidance] = useState("");
  const [miscellaneousDescription, setMiscellaneousDescription] = useState("");
  const [miscellaneousPrice, setMiscellaneousPrice] = useState("");
  const [miscellaneousKind, setMiscellaneousKind] = useState<"consultancy" | "development">();
  const [miscellaneousAttachments, setMiscellaneousAttachments] = useState<PendingDealAttachment[]>([]);
  const [attachmentDealId, setAttachmentDealId] = useState<string | null>(null);
  const [extraTravelVisits, setExtraTravelVisits] = useState(0);
  const [implementationAdjustment, setImplementationAdjustment] = useState(0);
  const [transferStatus, setTransferStatus] = useState("");
  const [transferBusy, setTransferBusy] = useState(false);

  useEffect(() => {
    const controller = new AbortController();

    void fetch("/api/smart-trade/relations/search?query=", {
      cache: "no-store",
      signal: controller.signal,
    }).then((response) => response.json()).catch(() => undefined);

    const requests = relationRequestRef;
    return () => { controller.abort(); requests.current++; };
  }, []);

  const currentAssets = useMemo(() => assets.filter((asset) => !asset.futureStartDate), [assets]);
  const relationCurrentPrices = useMemo(() => getRelationCurrentPrices(currentAssets, pricingConfig), [currentAssets, pricingConfig]);
  const administrationNames = useMemo(() => getPackageAdministrationNames(assets), [assets]);
  const needsAdministration = !pinQuote && administrationNames.length > 1 && !administrationNames.includes(selectedAdministration);
  const administrationAssets = useMemo(() => pinQuote ? assets : getAdministrationAssets(assets, selectedAdministration), [assets, selectedAdministration, pinQuote]);
  const currentAdministrationAssets = useMemo(() => administrationAssets.filter((asset) => !asset.futureStartDate), [administrationAssets]);
  const futureAdministrationAssets = useMemo(() => getVisibleFutureAssets(administrationAssets), [administrationAssets]);
  const visibleAssets = useMemo(() => getVisibleAssets(currentAdministrationAssets), [currentAdministrationAssets]);
  const assetClassTotals = useMemo(() => getAssetClassTotals(visibleAssets), [visibleAssets]);
  const existingServiceCostCounts = useMemo(() => getServiceCostCounts(currentAdministrationAssets), [currentAdministrationAssets]);
  const existingSmartConnectRows = useMemo(() => getSmartConnectRows(currentAdministrationAssets), [currentAdministrationAssets]);
  const currentCustomerPortalKeys = useMemo(
    () => getCustomerPortalKeysFromAssets(visibleAssets, pricingConfig.customerPortalOptions),
    [pricingConfig.customerPortalOptions, visibleAssets],
  );

  const selectedPackageName = useMemo(
    () => visibleAssets.map(getSmartTradePackageName).find((packageName): packageName is string => Boolean(packageName)) ?? null,
    [visibleAssets],
  );
  const selectedPackage = useMemo(
    () => packages.find((packageConfig) => packageConfig.name === selectedPackageName) ?? null,
    [packages, selectedPackageName],
  );

  const currentModuleKeys = useMemo(() => applyModuleDependencies(getModuleKeysFromAssets(visibleAssets, modules)), [modules, visibleAssets]);
  const scheduledModuleDates = useMemo(
    () => getScheduledModuleDates(futureAdministrationAssets, modules, currentModuleKeys),
    [futureAdministrationAssets, modules, currentModuleKeys],
  );
  const selectedModules = useMemo(
    () => getEffectiveModulesByKeys(selectedModuleKeys, modules),
    [modules, selectedModuleKeys],
  );
  const addedModules = useMemo(
    () => selectedModules.filter((moduleConfig) => !currentModuleKeys.includes(moduleConfig.key)),
    [currentModuleKeys, selectedModules],
  );
  const modulesWithSetup = useMemo(
    () => canRemoveModuleSetup
      ? addedModules.filter((moduleConfig) => !removedModuleSetupKeys.includes(moduleConfig.key))
      : addedModules,
    [addedModules, canRemoveModuleSetup, removedModuleSetupKeys],
  );
  const removedModules = useMemo(
    () => getModulesByKeys(currentModuleKeys, modules).filter((moduleConfig) => !selectedModuleKeys.includes(moduleConfig.key)),
    [currentModuleKeys, modules, selectedModuleKeys],
  );
  const selectedPackageModuleCount = useMemo(() => getPackageRelevantModuleCount(selectedModuleKeys, modules), [modules, selectedModuleKeys]);
  const minimumPackage = useMemo(
    () => getMinimumPackageForPaidModules(selectedPackageModuleCount, packages),
    [packages, selectedPackageModuleCount],
  );
  const downgradeAvailable = Boolean(
    selectedPackage &&
    minimumPackage &&
    getPackageIndex(minimumPackage, packages) < getPackageIndex(selectedPackage, packages),
  );
  const targetPackage = downgradeAvailable && !allowPackageDowngrade
    ? selectedPackage
    : minimumPackage;
  const offerPackage = targetPackage ?? selectedPackage;
  const targetIncludedModuleKeys = useMemo(
    () => targetPackage ? getIncludedModuleKeysForPackage(selectedModuleKeys, targetPackage, modules) : [],
    [modules, selectedModuleKeys, targetPackage],
  );

  useEffect(() => {
    if (!downgradeAvailable && allowPackageDowngrade) setAllowPackageDowngrade(false);
  }, [allowPackageDowngrade, downgradeAvailable]);

  const selectedCustomerPortalOptions = useMemo(
    () => pricingConfig.customerPortalOptions.filter((option) => selectedCustomerPortalOptionKeys.includes(option.key)),
    [pricingConfig.customerPortalOptions, selectedCustomerPortalOptionKeys],
  );
  const smartConnectPricing = useMemo(
    () => getSmartConnectPricing(
      smartConnectConnections,
      pricingConfig.smartConnectTiers,
      pricingConfig.smartConnectExtraConnectionPrice,
    ),
    [pricingConfig.smartConnectExtraConnectionPrice, pricingConfig.smartConnectTiers, smartConnectConnections],
  );

  const serviceCostRows = useMemo(
    () =>
      SERVICE_COST_OPTIONS.map((option) => {
        const existingQuantity = existingServiceCostCounts[option.key] ?? 0;
        const offerQuantity = serviceCostQuantities[option.key] ?? 0;
        const annualPrice = pricingConfig.serviceCostOptions.find((priceOption) => priceOption.key === option.key)?.annualPrice ?? 0;
        return {
          ...option,
          annualPrice,
          existingQuantity,
          existingAnnualTotal: existingQuantity * annualPrice,
          offerQuantity,
          offerAnnualTotal: offerQuantity * annualPrice,
        };
      }),
    [existingServiceCostCounts, pricingConfig.serviceCostOptions, serviceCostQuantities],
  );

  const existingServiceCostRows = serviceCostRows.filter((option) => option.existingQuantity > 0);
  const selectedServiceCostRows = serviceCostRows.filter((option) => option.offerQuantity > 0);
  const existingServiceCostTotal = existingServiceCostRows.reduce((sum, option) => sum + option.existingQuantity, 0);
  const existingServiceCostAnnualTotal = existingServiceCostRows.reduce((sum, option) => sum + option.existingAnnualTotal, 0);
  const serviceCostAnnualTotal = selectedServiceCostRows.reduce((sum, option) => sum + option.offerAnnualTotal, 0);
  const serviceCostPriceLabel = new Set(serviceCostRows.map((option) => option.annualPrice)).size === 1
    ? `${euro.format(serviceCostRows[0]?.annualPrice ?? 0)} per jaar per stuk`
    : "Prijzen per servicekostenregel";

  const shouldIncludeSupport = useMemo(() => hasSupportAsset(visibleAssets), [visibleAssets]);
  const scheduledSupportDate = shouldIncludeSupport ? null : getScheduledSupportDate(futureAdministrationAssets);
  const existingExtraUserCount = useMemo(
    () => getExtraUserLicenseCount(visibleAssets, selectedPackageName),
    [selectedPackageName, visibleAssets],
  );
  const existingUserCount = existingExtraUserCount + 1;
  const safeExtraUsersToOffer = Math.max(0, Math.floor(extraUsersToOffer));
  const safeChauffeurExtraUsersToOffer = Math.max(0, Math.floor(chauffeurExtraUsersToOffer));
  const extraUserLicenseTotal = offerPackage ? safeExtraUsersToOffer * offerPackage.licenseExtra : 0;
  const extraUserSupportTotal = offerPackage && shouldIncludeSupport ? safeExtraUsersToOffer * offerPackage.supportExtra : 0;
  const chauffeurExtraUserLicenseTotal = offerPackage
    ? safeChauffeurExtraUsersToOffer * offerPackage.licenseExtra
    : 0;
  const chauffeurExtraUserSupportTotal = offerPackage && shouldIncludeSupport
    ? safeChauffeurExtraUsersToOffer * offerPackage.supportExtra
    : 0;
  const upsellMonthlyTotal =
    extraUserLicenseTotal +
    extraUserSupportTotal +
    chauffeurExtraUserLicenseTotal +
    chauffeurExtraUserSupportTotal;
  const missingSupportBaseTotal = offerPackage && includeMissingSupportOffer ? offerPackage.supportFirst : 0;
  const targetExtraUserCount = existingExtraUserCount + safeExtraUsersToOffer + safeChauffeurExtraUsersToOffer;
  const missingSupportExtraTotal = offerPackage && includeMissingSupportOffer
    ? targetExtraUserCount * offerPackage.supportExtra
    : 0;
  const missingSupportMonthlyTotal = missingSupportBaseTotal + missingSupportExtraTotal;
  const customerPortalMonthlyTotal = selectedCustomerPortalOptions.reduce((sum, option) => sum + option.monthlyPrice, 0);

  const hasModuleSelectionChanges = !isSameModuleSelection(currentModuleKeys, selectedModuleKeys);
  const hasPackageChange = Boolean(selectedPackage && targetPackage && selectedPackage.key !== targetPackage.key);
  const packageChangeDirection = selectedPackage && targetPackage && getPackageIndex(targetPackage, packages) > getPackageIndex(selectedPackage, packages)
    ? "upgrade nodig"
    : "downgrade geselecteerd";
  const currentModuleMonthly = selectedPackage ? getModuleMonthlyForPackage(currentModuleKeys, selectedPackage, modules) : 0;
  const targetModuleMonthly = targetPackage ? getModuleMonthlyForPackage(selectedModuleKeys, targetPackage, modules) : 0;
  const moduleMonthlyDelta = targetModuleMonthly - currentModuleMonthly;
  const moduleImplementationTotal = modulesWithSetup.reduce((sum, moduleConfig) => sum + (moduleConfig.setupCost ?? 0), 0);
  const currentLicenseMonthly = selectedPackage ? selectedPackage.licenseFirst + existingExtraUserCount * selectedPackage.licenseExtra : 0;
  const currentSupportMonthly = selectedPackage && shouldIncludeSupport
    ? selectedPackage.supportFirst + existingExtraUserCount * selectedPackage.supportExtra
    : 0;
  const currentRecurringMonthly = currentLicenseMonthly + currentSupportMonthly + currentModuleMonthly;
  const targetLicenseMonthly = targetPackage ? targetPackage.licenseFirst + existingExtraUserCount * targetPackage.licenseExtra : 0;
  const targetSupportMonthly = targetPackage && shouldIncludeSupport
    ? targetPackage.supportFirst + existingExtraUserCount * targetPackage.supportExtra
    : 0;
  const targetRecurringMonthly = targetLicenseMonthly + targetSupportMonthly + targetModuleMonthly;
  const recurringMonthlyDelta = targetRecurringMonthly - currentRecurringMonthly;
  const existingSmartConnectAssetTotal = existingSmartConnectRows.reduce((sum, row) => sum + row.quantity, 0);
  const existingSmartConnectTotal = existingSmartConnectRows.reduce((sum, row) => sum + row.totalConnections, 0);
  const customerPortalAddedOptions = useMemo(
    () => selectedCustomerPortalOptions.filter((option) => !currentCustomerPortalKeys.includes(option.key)),
    [currentCustomerPortalKeys, selectedCustomerPortalOptions],
  );
  const miscellaneousAmount = useMemo(
    () => parseEuroInput(miscellaneousPrice),
    [miscellaneousPrice],
  );
  const miscellaneousOfferText = useMemo(
    () => formatMiscellaneousOfferText(miscellaneousDescription),
    [miscellaneousDescription],
  );
  const hasMiscellaneousOfferItem = Boolean(miscellaneousOfferText);
  const miscellaneousNeedsChoice = !pinQuote && hasMiscellaneousOfferItem && !miscellaneousKind;
  const administrationPrice = offerPackage ? EXTRA_ADMINISTRATION_MONTHLY_PRICES[offerPackage.key] : NaN;
  const administrationPriceValid = Number.isFinite(administrationPrice) && administrationPrice >= 0;
  const administrationLines = useMemo(() => offerPackage && extraAdministrations > 0 && administrationPriceValid
    ? getExtraAdministrationLines(offerPackage, extraAdministrations, administrationPrice, shouldIncludeSupport || includeMissingSupportOffer)
    : [], [offerPackage, extraAdministrations, administrationPriceValid, administrationPrice, shouldIncludeSupport, includeMissingSupportOffer]);
  const administrationIncomplete = !pinQuote && extraAdministrations > 0 && (!offerPackage || !administrationPriceValid);
  const inspectionNames = useMemo(() => getAdministrationNames(visibleAssets.filter((asset) => getSmartTradePackageName(asset) === selectedPackageName)), [visibleAssets, selectedPackageName]);
  const inspectionName = inspectionNames.length === 1 ? inspectionNames[0] : inspectionNames.includes(selectedInspectionName) ? selectedInspectionName : "";
  const inspectionPrice = selectedPackage?.licenseExtra ?? NaN;
  const inspectionPriceValid = Number.isFinite(inspectionPrice) && inspectionPrice >= 0;
  const inspectionLines = useMemo(() => inspectionAdministration && selectedPackage && inspectionPriceValid
    ? getInspectionAdministrationLines(selectedPackage, inspectionPrice, inspectionName)
    : [], [inspectionAdministration, selectedPackage, inspectionPriceValid, inspectionPrice, inspectionName]);
  const inspectionIncomplete = !pinQuote && inspectionAdministration && (!selectedPackage || !inspectionPriceValid || !inspectionName || hasPackageChange);
  const assetDealLines = useMemo(() => {
    if (pinQuote) return getWorldlineQuoteLines(worldlineQuote);
    const lines: AssetExpansionLine[] = [...administrationLines, ...inspectionLines];

    if (offerPackage && safeExtraUsersToOffer > 0) {
      lines.push({
        group: "Gebruikers",
        label: `Smart Trade ${offerPackage.name} Extra gebruiker`,
        quantity: safeExtraUsersToOffer,
        cadence: "monthly",
        amount: extraUserLicenseTotal,
      });

      if (shouldIncludeSupport && extraUserSupportTotal > 0) {
        lines.push({
          group: "Gebruikers",
          label: `Smart Trade ${offerPackage.name} Supportcontract Extra gebruiker`,
          quantity: safeExtraUsersToOffer,
          cadence: "monthly",
          amount: extraUserSupportTotal,
        });
      }
    }

    if (offerPackage && safeChauffeurExtraUsersToOffer > 0) {
      lines.push({
        group: "Chauffeursmodule",
        label: "Licentie extra gebruiker (chauffeursmodule)",
        quantity: safeChauffeurExtraUsersToOffer,
        cadence: "monthly",
        amount: chauffeurExtraUserLicenseTotal,
      });

      if (shouldIncludeSupport && chauffeurExtraUserSupportTotal > 0) {
        lines.push({
          group: "Chauffeursmodule",
          label: "Supportcontract extra gebruiker (chauffeursmodule)",
          quantity: safeChauffeurExtraUsersToOffer,
          cadence: "monthly",
          amount: chauffeurExtraUserSupportTotal,
        });
      }
    }

    if (offerPackage && includeMissingSupportOffer && missingSupportMonthlyTotal > 0) {
      lines.push({
        group: "Support",
        label: `Supportcontract Smart Trade ${offerPackage.name}`,
        quantity: targetExtraUserCount + 1,
        cadence: "monthly",
        amount: missingSupportMonthlyTotal,
      });
    }

    if (selectedPackage && targetPackage && hasModuleSelectionChanges && addedModules.length > 0) {
      lines.push({
        group: hasPackageChange ? "Pakket" : "Modules",
        label: hasPackageChange
          ? `Pakketadvies: Smart Trade ${selectedPackage.name} naar ${targetPackage.name}`
          : addedModules.length === 1
            ? addedModules[0].name
            : `Module-uitbreiding: ${formatModuleList(addedModules)}`,
        quantity: 1,
        cadence: "monthly",
        amount: Math.max(0, hasPackageChange ? recurringMonthlyDelta : moduleMonthlyDelta),
        note: hasPackageChange
          ? `${packageChangeDirection}: ${formatModuleList(addedModules)}`
          : addedModules.every((moduleConfig) => targetIncludedModuleKeys.includes(moduleConfig.key))
            ? `Inbegrepen in Smart Trade ${targetPackage.name}`
            : undefined,
      });
    }

    for (const moduleConfig of modulesWithSetup) {
      const implementationCost = moduleConfig.setupCost ?? 0;
      if (implementationCost > 0) {
        lines.push({
          group: "Implementatie",
          label: `Implementatie ${moduleConfig.name}`,
          moduleKey: moduleConfig.key,
          requiresTravel: moduleConfig.requiresTravel !== false,
          quantity: 1,
          cadence: "once",
          amount: implementationCost,
        });
      }
    }

    for (const option of customerPortalAddedOptions) {
      lines.push({
        group: "Klantenportaal",
        label: `Smart Trade - ${option.name}`,
        quantity: 1,
        cadence: "monthly",
        amount: option.monthlyPrice,
      });
    }

    if (smartConnectPricing.baseTier) {
      lines.push({
        group: "Smart Connect",
        label: `Smart Connect - ${formatConnectionCount(smartConnectPricing.baseTier.connections)}`,
        quantity: 1,
        cadence: "monthly",
        amount: smartConnectPricing.baseTier.monthlyPrice,
        note: `staffel voor ${formatConnectionCount(smartConnectPricing.connectionCount)}`,
      });

      if (smartConnectPricing.extraConnections > 0) {
        lines.push({
          group: "Smart Connect",
          label: "Smart Connect extra connectie",
          quantity: smartConnectPricing.extraConnections,
          cadence: "monthly",
          amount: smartConnectPricing.extraMonthly,
        });
      }
    }

    for (const option of selectedServiceCostRows) {
      lines.push({
        group: "Servicekosten",
        serviceCostKey: option.key,
        label: option.name,
        quantity: option.offerQuantity,
        cadence: "annual",
        amount: option.offerAnnualTotal,
      });
    }

    if (implementationAdjustment !== 0) {
      lines.push({
        group: "Implementatie",
        label: "Correctie implementatie",
        quantity: 1,
        cadence: "once",
        amount: implementationAdjustment,
      });
    }

    if (hasMiscellaneousOfferItem) {
      lines.push({
        group: "Diversen",
        miscellaneousKind,
        label: miscellaneousOfferText,
        quantity: 1,
        cadence: "once",
        amount: miscellaneousAmount,
      });
    }

    return lines;
  }, [
    inspectionLines,
    administrationLines,
    worldlineQuote,
    pinQuote,
    addedModules,
    chauffeurExtraUserLicenseTotal,
    chauffeurExtraUserSupportTotal,
    customerPortalAddedOptions,
    extraUserLicenseTotal,
    extraUserSupportTotal,
    hasPackageChange,
    hasModuleSelectionChanges,
    hasMiscellaneousOfferItem,
    implementationAdjustment,
    includeMissingSupportOffer,
    missingSupportMonthlyTotal,
    miscellaneousAmount,
    miscellaneousOfferText,
    miscellaneousKind,
    moduleMonthlyDelta,
    modulesWithSetup,
    offerPackage,
    packageChangeDirection,
    recurringMonthlyDelta,
    safeChauffeurExtraUsersToOffer,
    safeExtraUsersToOffer,
    selectedPackage,
    selectedServiceCostRows,
    shouldIncludeSupport,
    smartConnectPricing,
    targetPackage,
    targetExtraUserCount,
    targetIncludedModuleKeys,
  ]);
  const assetExpansionTotals = useMemo(() => getAssetExpansionTotals(assetDealLines), [assetDealLines]);
  const travelImplementationTotal = modulesWithSetup
    .filter((moduleConfig) => moduleConfig.requiresTravel !== false)
    .reduce((sum, moduleConfig) => sum + (moduleConfig.setupCost ?? 0), 0);
  const travelImplementationDays = pricingConfig.implementationDayRate > 0
    ? Math.max(0, travelImplementationTotal / pricingConfig.implementationDayRate)
    : 0;
  const totalTravelVisits = travelImplementationDays + extraTravelVisits;
  const canCalculateTravelCosts = totalTravelVisits > 0;
  const effectiveIncludeTravelCosts = !pinQuote && includeTravelCosts && canCalculateTravelCosts;
  const waitingForTravelPostcode = effectiveIncludeTravelCosts && loadingRelationPostcode;
  const travelCostQuote = useMemo(
    () => getTravelCostQuoteForPostcode(pricingConfig, travelPostcodePrefix),
    [pricingConfig, travelPostcodePrefix],
  );
  const travelCostTotal = effectiveIncludeTravelCosts && travelCostQuote
    ? totalTravelVisits * travelCostQuote.pricePerDay
    : 0;
  const currentCompleteMonthly = relationCurrentPrices.monthly;
  const newCompleteMonthly = currentCompleteMonthly + assetExpansionTotals.monthly;
  const currentCompleteAnnual = relationCurrentPrices.annual;
  const newCompleteAnnual = currentCompleteAnnual + assetExpansionTotals.annual;
  const transferHint = miscellaneousNeedsChoice ? "Selecteer Consultancy of Ontwikkeling bij de omschrijving in Diversen." : needsAdministration ? "Kies eerst een administratie." : !selectedRelation
    ? "Kies eerst een relatie. Daarna kun je geselecteerde uitbreidingen doorzetten naar Deals."
    : assetDealLines.length === 0
      ? "Selecteer of vul minimaal één uitbreiding in voordat je een deal maakt."
      : `${assetDealLines.length} uitbreidingsregels staan klaar om als deal op te slaan.`;

  function handleToggleModule(moduleKey: string) {
    setSelectedModuleKeys((currentKeys) => {
      if (currentKeys.includes(moduleKey)) return removeModuleAndDependents(moduleKey, currentKeys);
      return applyModuleDependencies([...currentKeys, moduleKey]);
    });
  }

  function handleToggleCustomerPortalOption(optionKey: string) {
    setSelectedCustomerPortalOptionKeys((currentKeys) => {
      if (currentKeys.includes(optionKey)) return currentKeys.filter((key) => key !== optionKey);
      return [...currentKeys, optionKey];
    });
  }

  function handleServiceCostQuantityChange(optionKey: string, value: string) {
    setServiceCostQuantities((currentQuantities) => ({
      ...currentQuantities,
      [optionKey]: getSafeQuantity(value),
    }));
  }

  function handleResetModules() {
    setSelectedModuleKeys(currentModuleKeys);
    setRemovedModuleSetupKeys([]);
    setAllowPackageDowngrade(false);
  }

  function handleRemoveModuleSetup(moduleKey: string) {
    if (!canRemoveModuleSetup) return;
    setRemovedModuleSetupKeys((keys) => keys.includes(moduleKey) ? keys : [...keys, moduleKey]);
  }

  async function handleSendExpansionsToDeals() {
    setTransferStatus("");

    if (miscellaneousNeedsChoice) {
      setTransferStatus("Selecteer Consultancy of Ontwikkeling bij de omschrijving in Diversen.");
      return;
    }

    if (!selectedRelation) {
      setTransferStatus("Kies eerst een relatie.");
      return;
    }

    if (needsAdministration || loadingAssets || !assetsReady) {
      setTransferStatus("Kies eerst een administratie en wacht tot de assets geladen zijn.");
      return;
    }

    if (loadingContactPerson) {
      setTransferStatus("Wacht tot de contactpersoon is opgehaald.");
      return;
    }

    if (waitingForTravelPostcode) {
      setTransferStatus("Wacht tot de postcode voor de reiskosten is opgehaald.");
      return;
    }

    if (pinQuote && !isWorldlineQuoteValid(worldlineQuote)) {
      setTransferStatus("Controleer de Worldline-offerte: vul geldige bedragen en omschrijvingen in.");
      return;
    }

    if (inspectionIncomplete) {
      setTransferStatus(hasPackageChange
        ? "Een inkijk administratie behoudt het huidige pakket. Herstel eerst de modulekeuze en pakketwijziging."
        : !inspectionName ? "Kies de administratie die moet worden omgezet." : "Geen artikelprijs gevonden voor inkijk administratie bij het huidige pakket.");
      return;
    }

    if (administrationIncomplete) {
      setTransferStatus("Geen artikelprijs gevonden voor extra administraties bij dit pakket.");
      return;
    }

    if (assetDealLines.length === 0) {
      setTransferStatus("Selecteer eerst minimaal één uitbreiding om door te zetten naar Deals.");
      return;
    }

    if (!user) {
      setTransferStatus("Je moet ingelogd zijn om een deal aan te maken.");
      return;
    }

    if (!supabase) {
      setTransferStatus("Supabase keys ontbreken.");
      return;
    }

    setTransferBusy(true);

    try {
      const request = relationRequestRef.current;
      const actual = await fetchQuoteAssets(selectedRelation.id, pinQuote);
      if (request !== relationRequestRef.current) return;
      if (usingLocalAssets ? !sameLocalAssets(assets, actual) : !sameQuoteAssets(assets, actual)) {
        if (hasMobilePortal()) {
          // Rebase the user's choices on the fresh snapshot without discarding
          // their additions or presenting retired modules as new purchases.
          const scoped = getAdministrationAssets(actual, selectedAdministration);
          const visible = getVisibleAssets(scoped.filter(asset => !asset.futureStartDate));
          const current = applyModuleDependencies(getModuleKeysFromAssets(visible, modules));
          const scheduled = getScheduledModuleDates(getVisibleFutureAssets(scoped), modules, current);
          const additions = selectedModuleKeys.filter(key => !currentModuleKeys.includes(key) && !scheduled.has(key));
          const retained = current.filter(key => !currentModuleKeys.includes(key) || selectedModuleKeys.includes(key));
          setSelectedModuleKeys(applyModuleDependencies([...new Set([...retained, ...additions])]));
          const portals = getCustomerPortalKeysFromAssets(visible, pricingConfig.customerPortalOptions);
          setSelectedCustomerPortalOptionKeys([...new Set([...portals, ...selectedCustomerPortalOptionKeys.filter(key => !currentCustomerPortalKeys.includes(key))])]);
          setAssets(actual);
          setAssetStatus(actual.length ? "" : "Geen assets gevonden voor " + selectedRelation.name + ".");
          setUsingLocalAssets(false);
          setTransferStatus("De assets zijn gewijzigd. De actuele gegevens zijn geladen. Controleer de offerte en sla opnieuw op.");
        } else {
          setAssetsReady(false);
          setTransferStatus("De assets of contractprijzen zijn gewijzigd. Selecteer de relatie opnieuw en controleer de offerte.");
        }
        return;
      }
      const verifiedPrices = getRelationCurrentPrices(actual.filter(asset => !asset.futureStartDate), pricingConfig);
      const finalPackage = targetPackage ?? selectedPackage ?? packages[packages.length - 1];
      const expansionTotals = assetExpansionTotals;
      const quantities = getRequiredModuleQuantities(
        Object.fromEntries(
          modules.map((moduleConfig) => [moduleConfig.key, addedModules.some((addedModule) => addedModule.key === moduleConfig.key) ? 1 : 0]),
        ),
        safeChauffeurExtraUsersToOffer,
      );
      const extraUsersForDeal = safeExtraUsersToOffer + safeChauffeurExtraUsersToOffer;
      const manualImplementationAdjustment = expansionTotals.once;
      const pricingResults = calculatePricing({
        extraUsers: extraUsersForDeal,
        chauffeurUsers: safeChauffeurExtraUsersToOffer,
        manualImplementationAdjustment,
        quantities,
      }, pricingConfig);
      const activeResult = pricingResults.find((packageResult) => packageResult.key === finalPackage.key) ?? pricingResults[0];
      const addedModuleKeys = new Set([
        ...addedModules.map((moduleConfig) => moduleConfig.key),
        ...(safeChauffeurExtraUsersToOffer > 0 && !currentModuleKeys.includes("digitaleOndertekening")
          ? ["digitaleOndertekening"]
          : []),
      ]);
      const selectedModuleRows = (pinQuote ? [] : modules)
        .filter((moduleConfig) => addedModuleKeys.has(moduleConfig.key))
        .map((moduleConfig) => {
          const effectiveModule = getEffectiveModuleConfig(
            moduleConfig,
            quantities,
            safeChauffeurExtraUsersToOffer,
          );
          const quantity = quantities[moduleConfig.key] ?? 0;

          return {
            ...effectiveModule,
            qty: quantity,
            total: effectiveModule.monthlyPrice * quantity,
          };
        });
      const notes = buildAssetDealNotes(selectedRelation, assetDealLines);

      const payload = {
        user_id: user.id,
        customer_name: selectedRelation.name,
        smart_trade_relation_id: Number(selectedRelation.id),
        quote_title: `${pinQuote ? `Offerte ${worldlineQuote.product.trim()}` : isMiscellaneousOnly(assetDealLines) ? "Diversen" : "Uitbreidingen"} ${selectedRelation.name}`,
        contact_name: dealContactName.trim() || null,
        sales_name: getUserDisplayName(user, profile),
        package_key: activeResult.key,
        package_name: "Uitbreiding",
        total_users: extraUsersForDeal,
        contract_months: 1,
        discount_pct: 0,
        include_vat: false,
        manual_monthly_adjustment: 0,
        manual_implementation_adjustment: manualImplementationAdjustment,
        monthly_base: expansionTotals.monthly,
        monthly_total: expansionTotals.monthly,
        implementation_total: expansionTotals.once + travelCostTotal,
        contract_value: expansionTotals.monthly + expansionTotals.annual + expansionTotals.once + travelCostTotal,
        annual_recurring: expansionTotals.monthly * 12 + expansionTotals.annual,
        modules: selectedModuleRows,
        notes,
        calculator_inputs: {
          implementationDayRate: pricingConfig.implementationDayRate,
          extraUsers: safeExtraUsersToOffer,
          chauffeurExtraUsers: safeChauffeurExtraUsersToOffer,
          selectedPackage: activeResult.key,
          manualImplementationAdjustment,
          includeVat: false,
          includeSupport: shouldIncludeSupport || includeMissingSupportOffer,
          customerPortalOptionKeys: customerPortalAddedOptions.map((option) => option.key),
          smartConnectConnections,
          includeTravelCosts: effectiveIncludeTravelCosts,
          travelPostcodePrefix,
          extraTravelVisits: pinQuote ? 0 : extraTravelVisits,
          travelCostPerDay: travelCostQuote?.pricePerDay ?? 0,
          travelCostTotal,
          travelRegion: travelCostQuote?.postcodeRow?.region ?? null,
          quantities,
          quoteLayout: getInitialQuoteLayout("assets-expansion", assetDealLines),
          assetsExpansion: {
            source: "assets" as const,
            relationId: selectedRelation.id,
            relationName: selectedRelation.name,
            administrationName: inspectionAdministration ? inspectionName || undefined : selectedAdministration || undefined,
            currentPackageName: selectedPackageName,
            targetPackageName: activeResult.name,
            priceComparison: pinQuote ? undefined : {
              source: verifiedPrices.source,
              currentMonthly: verifiedPrices.monthly,
              newMonthly: verifiedPrices.monthly + expansionTotals.monthly,
              currentAnnual: verifiedPrices.annual,
              newAnnual: verifiedPrices.annual + expansionTotals.annual,
              currentPackageMonthly: verifiedPrices.packageMonthly,
              currentCustomerPortalMonthly: verifiedPrices.customerPortalMonthly,
              currentSmartConnectMonthly: verifiedPrices.smartConnectMonthly,
            },
            guidanceText: pinQuote ? getWorldlineQuoteGuidance(worldlineQuote, offerGuidance) : offerGuidance.trim() || undefined,
            createdAt: new Date().toISOString(),
            lines: assetDealLines,
          },
        },
      };

      const result = await createDealWithFallback(supabase, payload);

      if (result.error || !result.deal?.id) {
        setTransferStatus(`Deal aanmaken mislukt: ${result.error ?? "het dealnummer kon niet worden geopend."}`);
        return;
      }

      if (!pinQuote && miscellaneousAttachments.length) {
        setAttachmentDealId(result.deal.id);
        try {
          await uploadDealAttachments(result.deal.id, miscellaneousAttachments);
        } catch (error) {
          setTransferStatus(`De deal is opgeslagen, maar niet alle bijlagen zijn geüpload. ${error instanceof Error ? error.message : "Probeer de upload opnieuw."}`);
          return;
        }
      }
      setTransferStatus(result.warning ?? "Uitbreidingen zijn doorgestuurd naar Deals.");
      router.push(`/deals/${result.deal.id}`);
    } catch (error) {
      setTransferStatus(error instanceof Error ? error.message : "Deal aanmaken mislukt.");
    } finally {
      setTransferBusy(false);
    }
  }

  function renderModuleImplementationRows() {
    if (addedModules.length === 0) {
      return (
        <div className={styles.quoteRow}>
          <span>0x</span>
          <strong>Implementatie modules</strong>
          <span>geen toegevoegde modules</span>
          <strong>{euro.format(0)}</strong>
        </div>
      );
    }

    return modulesWithSetup.map((moduleConfig) => {
      const implementationCost = moduleConfig.setupCost ?? 0;
      return (
        <div key={`implementation-${moduleConfig.key}`} className={styles.quoteRow}>
          <span>1x</span>
          <strong>Implementatie {moduleConfig.name}</strong>
          <span>{formatImplementationBasis(implementationCost)}</span>
          <div className={styles.quoteSetupAmount}>
            <strong>{euro.format(implementationCost)}</strong>
            {canRemoveModuleSetup && implementationCost > 0 ? (
              <button
                type="button"
                className={styles.removeModuleSetupButton}
                aria-label={`Implementatie ${moduleConfig.name} verwijderen`}
                title={`Implementatie ${moduleConfig.name} verwijderen`}
                onClick={() => handleRemoveModuleSetup(moduleConfig.key)}
              >
                <Trash2 size={16} aria-hidden="true" />
              </button>
            ) : null}
          </div>
        </div>
      );
    });
  }

  async function handleSearchRelations(event: FormEvent) {
    event.preventDefault();
    relationRequestRef.current++;
    setLoadingAssets(false);
    setLoadingContactPerson(false);
    setLoadingRelationPostcode(false);

    setSearchStatus("");
    setAssetStatus("");
    setTransferStatus("");
    setSearching(true);
    setSelectedRelation(null);
    setAssetsReady(false);
    setUsingLocalAssets(false);
    setAssets([]);
    setSelectedAdministration("");
    setExtraAdministrations(0);
    setInspectionAdministration(false);
    setSelectedInspectionName("");
    setExtraUsersToOffer(0);
    setChauffeurExtraUsersToOffer(0);
    setSelectedModuleKeys([]);
    setRemovedModuleSetupKeys([]);
    setAllowPackageDowngrade(false);
    setIncludeMissingSupportOffer(false);
    setSelectedCustomerPortalOptionKeys([]);
    setSmartConnectConnections(0);
    setServiceCostQuantities(getInitialServiceCostQuantities());
    setIncludeTravelCosts(true);
    setTravelPostcodePrefix("");
    setDealContactName("");
    setContactPersonStatus("");
    setLoadingContactPerson(false);
    setOfferGuidance("");
    setWorldlineQuote(defaultWorldlineQuote());
    setMiscellaneousDescription("");
    setMiscellaneousPrice("");
    setExtraTravelVisits(0);
    setImplementationAdjustment(0);

    try {
      const response = await fetch(`/api/smart-trade/relations/search?query=${encodeURIComponent(query)}&scope=all`);
      const json = await response.json();

      if (!response.ok) {
        setSearchStatus(json.error ?? "Relaties zoeken mislukt.");
        return;
      }

      setRelations(json.relations ?? []);
      if ((json.relations ?? []).length === 0) setSearchStatus("Geen relaties gevonden.");
    } catch (error) {
      setSearchStatus(error instanceof Error ? error.message : "Relaties zoeken mislukt.");
    } finally {
      setSearching(false);
    }
  }

  async function handleSelectRelation(relation: RelationOption) {
    const request = ++relationRequestRef.current;
    setSelectedRelation(relation);
    setAssetStatus("");
    setTransferStatus("");
    setLoadingAssets(true);
    setAssetsReady(false);
    setUsingLocalAssets(false);
    setAssets([]);
    setSelectedAdministration("");
    setExtraAdministrations(0);
    setInspectionAdministration(false);
    setSelectedInspectionName("");
    setExtraUsersToOffer(0);
    setChauffeurExtraUsersToOffer(0);
    setSelectedModuleKeys([]);
    setRemovedModuleSetupKeys([]);
    setAllowPackageDowngrade(false);
    setIncludeMissingSupportOffer(false);
    setSelectedCustomerPortalOptionKeys([]);
    setSmartConnectConnections(0);
    setServiceCostQuantities(getInitialServiceCostQuantities());
    setIncludeTravelCosts(true);
    travelPostcodeManuallyEditedRef.current = false;
    setTravelPostcodePrefix(normalizePostcodePrefix(relation.postcode ?? ""));
    setLoadingRelationPostcode(true);
    setDealContactName("");
    setContactPersonStatus("Primaire contactpersoon wordt opgehaald...");
    setLoadingContactPerson(true);
    setOfferGuidance("");
    setWorldlineQuote(defaultWorldlineQuote());
    setMiscellaneousDescription("");
    setMiscellaneousPrice("");
    setExtraTravelVisits(0);
    setImplementationAdjustment(0);

    const relationUrl = `/api/smart-trade/relations/${encodeURIComponent(relation.id)}`;
    void fetch(`${relationUrl}?view=primary-contact`)
      .then(async (response) => {
        if (!response.ok) throw new Error("Primaire contactpersoon ophalen mislukt.");
        const { primaryContact } = await response.json() as PrimaryContactResponse;
        if (request !== relationRequestRef.current) return;

        const primaryContactName = typeof primaryContact?.name === "string" ? primaryContact.name.trim() : "";
        setDealContactName(primaryContactName);
        setContactPersonStatus(
          primaryContactName
            ? ""
            : "Geen primaire contactpersoon gevonden. Vul de naam voor deze deal handmatig in.",
        );
      })
      .catch(() => {
        if (request === relationRequestRef.current) {
          setContactPersonStatus("Primaire contactpersoon kon niet worden opgehaald. Vul de naam voor deze deal handmatig in.");
        }
      })
      .finally(() => {
        if (request === relationRequestRef.current) setLoadingContactPerson(false);
      });

    void fetch(`${relationUrl}?view=relation`)
      .then(async (response) => {
        if (!response.ok) return;
        const { relation: details } = await response.json() as RelationDetailResponse;
        if (request !== relationRequestRef.current || travelPostcodeManuallyEditedRef.current) return;
        if (typeof details?.postcode === "string" && details.postcode) {
          setTravelPostcodePrefix(normalizePostcodePrefix(details.postcode));
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (request === relationRequestRef.current) setLoadingRelationPostcode(false);
      });

    try {
      const local = hasMobilePortal();
      setUsingLocalAssets(local);
      const nextAssets: AssetRecord[] = local
        ? await localQuoteAssets(relation.id, () => request === relationRequestRef.current)
        : await fetchQuoteAssets(relation.id, pinQuote);
      if (request !== relationRequestRef.current) return;
      setAssetsReady(true);
      const nextAdministrationAssets = pinQuote ? nextAssets : getAdministrationAssets(nextAssets, "");
      const nextVisibleAssets = getVisibleAssets(nextAdministrationAssets.filter((asset) => !asset.futureStartDate));
      setAssets(nextAssets);
      setSelectedModuleKeys(applyModuleDependencies(getModuleKeysFromAssets(nextVisibleAssets, modules)));
      setSelectedCustomerPortalOptionKeys(getCustomerPortalKeysFromAssets(nextVisibleAssets, pricingConfig.customerPortalOptions));

      if (nextAssets.length === 0) setAssetStatus(`Geen assets gevonden voor ${relation.name}.`);
    } catch (error) {
      if (request !== relationRequestRef.current) return;
      setAssetStatus(error instanceof Error ? error.message : "Assets ophalen mislukt.");
    } finally {
      if (request === relationRequestRef.current) setLoadingAssets(false);
    }
  }

  function handleSelectAdministration(name: string) {
    if (name === selectedAdministration) return;
    const nextVisibleAssets = getVisibleAssets(getAdministrationAssets(assets, name).filter((asset) => !asset.futureStartDate));
    setSelectedAdministration(name);
    setExtraAdministrations(0);
    setInspectionAdministration(false);
    setSelectedInspectionName("");
    setExtraUsersToOffer(0);
    setChauffeurExtraUsersToOffer(0);
    setSelectedModuleKeys(applyModuleDependencies(getModuleKeysFromAssets(nextVisibleAssets, modules)));
    setSelectedCustomerPortalOptionKeys(getCustomerPortalKeysFromAssets(nextVisibleAssets, pricingConfig.customerPortalOptions));
    setRemovedModuleSetupKeys([]);
    setAllowPackageDowngrade(false);
    setIncludeMissingSupportOffer(false);
    setSmartConnectConnections(0);
    setServiceCostQuantities(getInitialServiceCostQuantities());
    setIncludeTravelCosts(true);
    setOfferGuidance("");
    setMiscellaneousDescription("");
    setMiscellaneousPrice("");
    setExtraTravelVisits(0);
    setImplementationAdjustment(0);
    setTransferStatus("");
  }

  function renderModuleOption(moduleConfig: ModuleConfig) {
    const key = moduleConfig.key;
    const startDate = scheduledModuleDates.get(key);
    const selected = selectedModuleKeys.includes(key);
    const current = currentModuleKeys.includes(key);
    const scheduledRequirement = !startDate && !selected
      ? applyModuleDependencies([key]).find((requiredKey) => scheduledModuleDates.has(requiredKey))
      : undefined;
    const className = startDate ? styles.moduleOptionScheduled : selected ? styles.moduleOptionSelected : "";

    return (
      <label key={key} className={`${styles.moduleOption} ${className}`}>
        <input type="checkbox" checked={selected || Boolean(startDate)} disabled={Boolean(startDate || scheduledRequirement)} onChange={() => handleToggleModule(key)} />
        <span>
          <strong>{moduleConfig.name}</strong>
          {startDate ? (
            <time dateTime={startDate}>Ingepland vanaf {startDate.split("-").reverse().join("-")}</time>
          ) : (
            <>
              <small>{moduleConfig.monthlyPrice > 0 ? `${euro.format(moduleConfig.monthlyPrice)} p/m` : "Gratis module"}</small>
              {getModuleRuleNotes(moduleConfig, modules).map((note) => <small key={note}>{note}</small>)}
              {scheduledRequirement ? <small>{getModuleName(scheduledRequirement, modules)} is ingepland</small> : null}
            </>
          )}
        </span>
        {current ? <em>huidig</em> : null}
      </label>
    );
  }

  function renderTransferActionPanel() {
    return (
      <section className={`card panel ${styles.transferPanel}`}>
        <div className={styles.transferPanelTop}>
          <div>
            <div className="eyebrow">Deals</div>
            <h2 className="headline">{pinQuote ? "Offerte voorbereiden" : "Uitbreidingen doorzetten"}</h2>
            <p className={miscellaneousNeedsChoice ? styles.miscellaneousChoiceWarning : "subtext"}>{pinQuote ? "Sla de offerte op als deal. Daar kun je de offerte bekijken en de PDF downloaden." : transferHint}</p>
          </div>

          <div className={`brand-actions ${styles.transferActions}`}>
            <StatusPill tone={assetDealLines.length > 0 ? "success" : "warning"}>
              {assetDealLines.length} regels
            </StatusPill>
            <button
              type="button"
              className="primary-button"
              disabled={Boolean(attachmentDealId) || transferBusy || miscellaneousNeedsChoice || needsAdministration || loadingAssets || !assetsReady || loadingContactPerson || waitingForTravelPostcode || administrationIncomplete || inspectionIncomplete || (pinQuote && (!selectedRelation || !isWorldlineQuoteValid(worldlineQuote)))}
              onClick={() => void handleSendExpansionsToDeals()}
            >
              <FileText size={16} />
              {transferBusy ? "Deal wordt gemaakt..." : pinQuote ? "Offerte als deal opslaan" : "Maak deal van uitbreidingen"}
            </button>
          </div>
        </div>

        {assetDealLines.length > 0 ? (
          <div className={styles.transferPreview}>
            {assetDealLines.slice(0, 4).map((line, index) => (
              <div key={`${line.group}-${line.label}-${index}`}>
                <span>{line.quantity}x {line.label}</span>
                <strong>{formatLineAmount(line)}</strong>
              </div>
            ))}
            {assetDealLines.length > 4 ? (
              <div>
                <span>Extra regels</span>
                <strong>+{assetDealLines.length - 4}</strong>
              </div>
            ) : null}
          </div>
        ) : null}

        {transferStatus ? <div className="save-status">{transferStatus}</div> : null}
        {attachmentDealId ? <div className="button-row">
          <button type="button" className="secondary-button" disabled={transferBusy} onClick={async () => {
            setTransferBusy(true);
            try { await uploadDealAttachments(attachmentDealId, miscellaneousAttachments); router.push(`/deals/${attachmentDealId}`); }
            catch (error) { setTransferStatus(error instanceof Error ? error.message : "Bijlagen uploaden mislukt."); }
            finally { setTransferBusy(false); }
          }}>Bijlagen opnieuw uploaden</button>
          <a href={`/deals/${attachmentDealId}`}>Opgeslagen deal openen</a>
        </div> : null}
      </section>
    );
  }

  return (
    <div className="page-shell">
      <div className="container stack-4">
        <header className="brand-hero card">
          <div>
            <div className="brand-mark">{pinQuote ? "Worldline" : "Assets"}</div>
            <h1>{pinQuote ? "Offerte" : "Assets en upsell-kansen"}</h1>
            <p>{pinQuote ? "Maak een Worldline-offerte met apparaten, setup, servicekosten en optioneel een pincontract." : "Zoek een debiteur en bekijk Smart Trade assets, Worldline servicekosten en CCV servicekosten."}</p>
          </div>
          <div className="brand-actions">
            {!pinQuote ? <StatusPill tone="success">{assetClassTotals.length} assetclass totalen</StatusPill> : null}
            {!pinQuote ? <StatusPill tone="warning">{visibleAssets.length + futureAdministrationAssets.length} getoonde assets</StatusPill> : null}
          </div>
        </header>

        <section className={`card panel ${styles.assetsSearchPanel}`}>
          <div className="top-row">
            <div>
              <div className="eyebrow">Stap 1</div>
              <h2 className="headline">Debiteur zoeken</h2>
              <p className="subtext">Zoek op bedrijfsnaam, contactnaam, e-mail of relatienummer.</p>
            </div>
            <div className="icon-badge"><Search size={26} /></div>
          </div>

          <form onSubmit={handleSearchRelations} className={styles.assetSearchForm}>
            <input
              className={`input ${styles.assetSearchInput}`}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Bijv. Mellaart, Jansen, e-mail of ID..."
              required
            />
            <button type="submit" className={`primary-button ${styles.assetSearchButton}`} disabled={searching}>
              <Search size={16} />
              {searching ? "Zoeken..." : "Zoeken"}
            </button>
          </form>

          {relations.length > 0 ? (
            <div className={styles.relationResults}>
              <div className={styles.relationResultsHeader}>
                <span>Gevonden relaties</span>
                <span>{relations.length} resultaten</span>
              </div>
              <div className={styles.relationResultList}>
                {relations.map((relation) => (
                  <button
                    key={relation.id}
                    type="button"
                    className={`${styles.relationResultCard} ${selectedRelation?.id === relation.id ? styles.selectedResultCard : ""}`}
                    onClick={() => void handleSelectRelation(relation)}
                  >
                    <span className={styles.relationResultIcon}><Building2 size={18} /></span>
                    <span className={styles.relationResultContent}>
                      <strong>{relation.name}</strong>
                      <span className={styles.relationResultMeta}>
                        <span><Hash size={13} />ID {relation.id}</span>
                        {relation.debtorNumber ? <span>Debiteur {relation.debtorNumber}</span> : null}
                        {relation.email ? <span><Mail size={13} />{relation.email}</span> : null}
                      </span>
                    </span>
                    <span className={styles.relationResultAction}>
                      {selectedRelation?.id === relation.id ? "Geselecteerd" : "Selecteer"}
                      <ChevronRight size={16} />
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {selectedRelation ? (
            <div className={styles.dealContactEditor} aria-busy={loadingContactPerson}>
              <div className={styles.dealContactHeading}>
                <span className={styles.relationResultIcon}><UserRound size={18} /></span>
                <div>
                  <strong>{selectedRelation.name}</strong>
                  <span>ID {selectedRelation.id} · Primaire contactpersoon</span>
                </div>
              </div>

              <label className="input-wrap">
                <span className="input-label">{pinQuote ? "Contactpersoon voor de offerte" : "Contactpersoon voor de deal"}</span>
                <input
                  className="input"
                  type="text"
                  value={dealContactName}
                  onChange={(event) => setDealContactName(event.target.value)}
                  placeholder={loadingContactPerson ? "Contactpersoon ophalen..." : "Vul een contactpersoon in"}
                  disabled={loadingContactPerson}
                />
                <span className={styles.dealContactHint}>
                  Je kunt deze tekst aanpassen. De wijziging wordt alleen bij de deal op sales.troublefree.nl opgeslagen en niet in Smart Trade.
                </span>
              </label>

              {contactPersonStatus ? (
                <div className={`save-status ${styles.assetsStatus}`}>{contactPersonStatus}</div>
              ) : null}
            </div>
          ) : null}

          {searchStatus ? <div className={`save-status ${styles.assetsStatus}`}>{searchStatus}</div> : null}
        </section>

        {!pinQuote ? <>
        {selectedRelation ? (
          <section className="card panel" aria-labelledby="administrations-heading">
            <div className="top-row">
              <div>
                <div className="eyebrow">Administratiecheck</div>
                <h2 className="headline" id="administrations-heading">Administraties bij deze klant</h2>
                <p className="subtext">Alleen namen tussen haakjes in Smart Trade-assets met een pakket tellen mee.</p>
              </div>
              <div className="icon-badge"><Building2 size={26} /></div>
            </div>
            <div role="status">
              {loadingAssets ? (
                <p className="subtext">Administraties worden gecontroleerd...</p>
              ) : assetStatus ? (
                <p className="subtext">Administraties konden niet worden gecontroleerd. {assetStatus}</p>
              ) : administrationNames.length === 0 ? (
                <p className="subtext">Geen administratienamen tussen haakjes gevonden. We kunnen niet vaststellen of deze klant meerdere administraties heeft.</p>
              ) : (
                <>
                  <p><strong>{administrationNames.length > 1
                    ? `Meerdere administraties aanwezig: ${administrationNames.length} herkend.`
                    : "1 administratie herkend in de assets."}</strong></p>
                  {administrationNames.length > 1 ? <div className={styles.relationResultList}>
                    {administrationNames.map((name) => <button type="button" key={name}
                      className={`${styles.relationResultCard} ${selectedAdministration === name ? styles.selectedResultCard : ""}`}
                      aria-pressed={selectedAdministration === name} disabled={transferBusy}
                      onClick={() => handleSelectAdministration(name)}>
                      <Building2 size={18} /><strong>{name}</strong>
                      <span>{selectedAdministration === name ? "Geselecteerd" : "Bekijk assets"}</span>
                    </button>)}
                  </div> : <p>{administrationNames[0]}</p>}
                  {administrationNames.length > 1 ? (
                    <p className="subtext">Kies een administratie om de bijbehorende assets en upsell-mogelijkheden te bekijken. Assets zonder administratienaam worden niet aan een bedrijf toegewezen.</p>
                  ) : null}
                </>
              )}
            </div>
          </section>
        ) : null}
        </> : null}
        {needsAdministration ? <section className="card panel"><p className="subtext">Kies hierboven een administratie om de assets te bekijken.</p></section> : <>
        {!pinQuote ? <>
        <section className="card panel">
          <div className="top-row">
            <div>
              <div className="eyebrow">Stap 2</div>
              <h2 className="headline">{selectedRelation ? `Assets voor ${selectedAdministration || selectedRelation.name}` : "Assets"}</h2>
              <p className="subtext">Actieve assets staan per assetclass gegroepeerd. Toekomstige assets hebben een startdatum.</p>
            </div>
            <div className="icon-badge"><Boxes size={26} /></div>
          </div>

          {loadingAssets ? (
            <p role="status" className="save-status">{usingLocalAssets ? "Wachten op de eerste assetsynchronisatie…" : "Assets en prijzen ophalen…"}</p>
          ) : !selectedRelation ? (
            <div className="empty-state">Kies eerst een relatie om assets te bekijken.</div>
          ) : assetStatus ? (
            <div className="empty-state">{assetStatus}
              {!assetsReady && <button type="button" className="secondary-button" onClick={() => handleSelectRelation(selectedRelation)}>Opnieuw laden</button>}
            </div>
          ) : visibleAssets.length === 0 && futureAdministrationAssets.length === 0 ? (
            <div className="empty-state">Geen relevante assets gevonden voor {selectedRelation.name}.</div>
          ) : (
            <div className={styles.quoteRows}>
              {assetClassTotals.map((assetTotal) => (
                <div key={assetTotal.key} className={styles.quoteRow}>
                  <span>{assetTotal.quantity}x</span>
                  <strong>{assetTotal.label}</strong>
                  <span>assetclass totaal</span>
                  <strong>{formatAssetQuantity(assetTotal.quantity)}</strong>
                </div>
              ))}
              {futureAdministrationAssets.map((asset) => (
                <div key={asset.id} className={`${styles.quoteRow} ${styles.futureAssetRow}`}>
                  <span>{getAssetQuantity(asset)}x</span>
                  <strong>{asset.name}</strong>
                  <time dateTime={asset.futureStartDate!}>Start op {asset.futureStartDate!.split("-").reverse().join("-")}</time>
                </div>
              ))}
            </div>
          )}
        </section>

        <AssetsSection key={`assets:extraUsers:${user?.id}`} preference="extraUsers" title="Extra gebruikers" enabled={!pinQuote} header={(toggle) => (<div className="top-row">
            <div>
              <div className="eyebrow">Stap 3</div>
              <h2 className="headline">{toggle}</h2>
              <p className="subtext">Maak eenvoudige voorstellen op basis van het pakket, bestaande gebruikers en support in de assets.</p>
            </div>
            <div className="icon-badge"><Sparkles size={26} /></div>
          </div>)}>

          {!selectedRelation ? (
            <div className="empty-state">Kies eerst een relatie om een voorstel te maken.</div>
          ) : !selectedPackageName ? (
            <div className="empty-state">Geen Smart Trade pakket gevonden voor deze relatie.</div>
          ) : !selectedPackage ? (
            <div className="empty-state">Geen prijsregel gevonden voor Smart Trade {selectedPackageName}.</div>
          ) : (
            <div className={styles.upsellStack}>
              <div className={styles.upsellPanel}>
                <div className={styles.upsellSummary}>
                  <div>
                    <div className={styles.assetTitle}>Extra gebruiker offerte</div>
                    <div className={styles.assetMeta}>Pakket: Smart Trade {offerPackage?.name ?? selectedPackage.name}</div>
                  </div>
                  <StatusPill tone={shouldIncludeSupport ? "success" : "warning"}>{shouldIncludeSupport ? "met support" : scheduledSupportDate ? "support ingepland" : "zonder support"}</StatusPill>
                </div>

                <label className={styles.upsellUserInput}>
                  <span>Aantal extra gebruikers</span>
                  <NumberStepper ariaLabel="Aantal extra gebruikers" min={0} value={extraUsersToOffer} onChange={(nextValue) => setExtraUsersToOffer(Math.floor(nextValue))} />
                </label>

                <label className={styles.upsellUserInput}>
                  <span>Aantal extra gebruikers chauffeursmodule</span>
                  <NumberStepper ariaLabel="Aantal extra gebruikers chauffeursmodule" min={0} value={chauffeurExtraUsersToOffer} onChange={(nextValue) => setChauffeurExtraUsersToOffer(Math.floor(nextValue))} />
                </label>

                <div className={styles.quoteRows}>
                  <div className={styles.quoteRow}>
                    <span>{safeExtraUsersToOffer}x</span>
                    <strong>Smart Trade {offerPackage?.name ?? selectedPackage.name} Extra gebruiker</strong>
                    <span>{euro.format(offerPackage?.licenseExtra ?? selectedPackage.licenseExtra)} p/m</span>
                    <strong>{euro.format(extraUserLicenseTotal)} p/m</strong>
                  </div>
                  {shouldIncludeSupport ? (
                    <div className={styles.quoteRow}>
                      <span>{safeExtraUsersToOffer}x</span>
                      <strong>Smart Trade {offerPackage?.name ?? selectedPackage.name} Supportcontract Extra gebruiker</strong>
                      <span>{euro.format(offerPackage?.supportExtra ?? selectedPackage.supportExtra)} p/m</span>
                      <strong>{euro.format(extraUserSupportTotal)} p/m</strong>
                    </div>
                  ) : null}
                  <div className={styles.quoteRow}>
                    <span>{safeChauffeurExtraUsersToOffer}x</span>
                    <strong>Licentie extra gebruiker (chauffeursmodule)</strong>
                    <span>{euro.format(offerPackage?.licenseExtra ?? selectedPackage.licenseExtra)} p/m</span>
                    <strong>{euro.format(chauffeurExtraUserLicenseTotal)} p/m</strong>
                  </div>
                  {shouldIncludeSupport ? (
                    <div className={styles.quoteRow}>
                      <span>{safeChauffeurExtraUsersToOffer}x</span>
                      <strong>Supportcontract extra gebruiker (chauffeursmodule)</strong>
                      <span>{euro.format(offerPackage?.supportExtra ?? selectedPackage.supportExtra)} p/m</span>
                      <strong>{euro.format(chauffeurExtraUserSupportTotal)} p/m</strong>
                    </div>
                  ) : null}
                </div>
                <div className={styles.quoteTotal}><span>Maandelijkse uitbreiding</span><strong>{euro.format(upsellMonthlyTotal)} p/m</strong></div>
              </div>

              {scheduledSupportDate ? (
                <div className={`${styles.upsellPanel} ${styles.supportOfferPanel}`}>
                  <label className={`${styles.moduleOption} ${styles.moduleOptionScheduled}`}>
                    <input type="checkbox" checked disabled />
                    <span>
                      <strong>Supportcontract</strong>
                      <time dateTime={scheduledSupportDate}>Ingepland vanaf {scheduledSupportDate.split("-").reverse().join("-")}</time>
                    </span>
                  </label>
                </div>
              ) : !shouldIncludeSupport ? (
                <div className={`${styles.upsellPanel} ${styles.supportOfferPanel}`}>
                  <div className={styles.upsellSummary}>
                    <div>
                      <div className={styles.assetTitle}>Supportcontract toevoegen</div>
                      <div className={styles.assetMeta}>Gebaseerd op Smart Trade {offerPackage?.name ?? selectedPackage.name} en de nieuwe gebruikersstand.</div>
                    </div>
                    <StatusPill tone={includeMissingSupportOffer ? "success" : "warning"}>{includeMissingSupportOffer ? "geselecteerd" : "niet geselecteerd"}</StatusPill>
                  </div>
                  <label className={`${styles.moduleOption} ${includeMissingSupportOffer ? styles.moduleOptionSelected : ""}`}>
                    <input type="checkbox" checked={includeMissingSupportOffer} onChange={(event) => setIncludeMissingSupportOffer(event.target.checked)} />
                    <span><strong>Supportcontract toevoegen</strong><small>Geen aantal veld nodig</small></span>
                    {includeMissingSupportOffer ? <em>geselecteerd</em> : null}
                  </label>
                  <div className={styles.quoteRows}>
                    {includeMissingSupportOffer ? (
                      <>
                        <div className={styles.quoteRow}>
                          <span>1x</span>
                          <strong>Smart Trade {offerPackage?.name ?? selectedPackage.name} Supportcontract</strong>
                          <span>{euro.format(offerPackage?.supportFirst ?? selectedPackage.supportFirst)} p/m</span>
                          <strong>{euro.format(missingSupportBaseTotal)} p/m</strong>
                        </div>
                        {targetExtraUserCount > 0 ? (
                          <div className={styles.quoteRow}>
                            <span>{targetExtraUserCount}x</span>
                            <strong>Smart Trade {offerPackage?.name ?? selectedPackage.name} Supportcontract Extra gebruiker</strong>
                            <span>{euro.format(offerPackage?.supportExtra ?? selectedPackage.supportExtra)} p/m</span>
                            <strong>{euro.format(missingSupportExtraTotal)} p/m</strong>
                          </div>
                        ) : null}
                      </>
                    ) : <div className="empty-state">Vink supportcontract aan om dit mee te nemen.</div>}
                  </div>
                  <div className={styles.quoteTotal}><span>Support uitbreiding</span><strong>{euro.format(missingSupportMonthlyTotal)} p/m</strong></div>
                </div>
              ) : null}
            </div>
          )}
        </AssetsSection>

        <AssetsSection key={`assets:modules:${user?.id}`} preference="modules" title="Modules" enabled={!pinQuote} header={(toggle) => (<div className="top-row">
            <div>
              <div className="eyebrow">Stap 4</div>
              <h2 className="headline">{toggle}</h2>
              <p className="subtext">Selecteer de gewenste module-eindstand. De offerte bepaalt daarna of het huidige pakket blijft passen.</p>
            </div>
            <div className="icon-badge"><Boxes size={26} /></div>
          </div>)}>

          {!selectedRelation ? (
            <div className="empty-state">Kies eerst een relatie om modules te adviseren.</div>
          ) : !selectedPackage || !targetPackage ? (
            <>
              {scheduledModuleDates.size > 0 ? (
                <div className={styles.moduleGrid}>
                  {modules.filter((moduleConfig) => scheduledModuleDates.has(moduleConfig.key)).map(renderModuleOption)}
                </div>
              ) : null}
              <div className="empty-state">{selectedPackageName ? "Geen pakketadvies beschikbaar." : "Geen actief Smart Trade pakket gevonden voor deze relatie."}</div>
            </>
          ) : (
            <div className={styles.modulePlanner}>
              <div className={styles.moduleSteps}>
                <div><span>1</span><strong>Alle modules</strong><small>{modules.length} opties</small></div>
                <div><span>2</span><strong>Selectie</strong><small>{selectedModules.length} geselecteerd</small></div>
                <div><span>3</span><strong>Pakketadvies</strong><small>{hasPackageChange ? `${selectedPackage.name} naar ${targetPackage.name}` : downgradeAvailable ? `${selectedPackage.name} behouden` : selectedPackage.name}</small></div>
                <div><span>4</span><strong>Implementatie</strong><small>{euro.format(moduleImplementationTotal)}</small></div>
              </div>

              <div className={styles.moduleGrid}>
                {modules.map(renderModuleOption)}
              </div>

              <div className={styles.moduleAdvice}>
                {downgradeAvailable && minimumPackage ? (
                  <label className={`${styles.packageDowngradeOption} ${allowPackageDowngrade ? styles.packageDowngradeOptionSelected : ""}`}>
                    <input
                      type="checkbox"
                      checked={allowPackageDowngrade}
                      onChange={(event) => setAllowPackageDowngrade(event.target.checked)}
                    />
                    <span>
                      <strong>Downgrade toestaan</strong>
                      <small>
                        Standaard blijft Smart Trade {selectedPackage.name} behouden. Selecteer dit alleen om Smart Trade {minimumPackage.name} voor te stellen.
                      </small>
                    </span>
                    <em>{allowPackageDowngrade ? "geselecteerd" : "standaard uit"}</em>
                  </label>
                ) : null}

                <div className={styles.moduleAdviceHeader}>
                  <div>
                    <div className={styles.assetTitle}>Module-offerte</div>
                    <div className={styles.assetMeta}>Huidig: Smart Trade {selectedPackage.name}. Advies: Smart Trade {targetPackage.name}.</div>
                  </div>
                  <div className={styles.moduleAdviceActions}>
                    <StatusPill tone={hasPackageChange ? "warning" : "success"}>
                      {hasPackageChange
                        ? packageChangeDirection
                        : downgradeAvailable
                          ? "huidig pakket behouden"
                          : "blijft binnen pakket"}
                    </StatusPill>
                    {hasModuleSelectionChanges ? <button type="button" className={styles.resetModulesButton} onClick={handleResetModules}>Reset selectie</button> : null}
                  </div>
                </div>

                <div className={styles.moduleSelectionSummary}>
                  <div><span>Toevoegen</span><strong>{formatModuleList(addedModules)}</strong></div>
                  <div><span>Ruilen/verwijderen</span><strong>{formatModuleList(removedModules)}</strong></div>
                </div>

                {hasPackageChange ? (
                  <div className={styles.quoteRows}>
                    <div className={styles.quoteRow}><span>1x</span><strong>Smart Trade {targetPackage.name} licentie</strong><span>{euro.format(targetPackage.licenseFirst)} p/m</span><strong>{euro.format(targetPackage.licenseFirst)} p/m</strong></div>
                    {existingExtraUserCount > 0 ? <div className={styles.quoteRow}><span>{existingExtraUserCount}x</span><strong>Smart Trade {targetPackage.name} licentie extra gebruiker</strong><span>{euro.format(targetPackage.licenseExtra)} p/m</span><strong>{euro.format(existingExtraUserCount * targetPackage.licenseExtra)} p/m</strong></div> : null}
                    {shouldIncludeSupport ? <div className={styles.quoteRow}><span>{existingUserCount}x</span><strong>Supportcontract Smart Trade {targetPackage.name}</strong><span>incl. extra gebruikers</span><strong>{euro.format(targetSupportMonthly)} p/m</strong></div> : null}
                    <div className={styles.quoteRow}><span>{selectedPackageModuleCount}x</span><strong>Modules binnen pakketadvies</strong><span>{targetPackage.includedModules} inbegrepen</span><strong>{euro.format(targetModuleMonthly)} p/m</strong></div>
                    {renderModuleImplementationRows()}
                    <div className={styles.quoteTotal}><span>Implementatie modules</span><strong>{euro.format(moduleImplementationTotal)}</strong></div>
                    <div className={styles.quoteTotal}><span>Huidige maandprijs</span><strong>{euro.format(currentRecurringMonthly)} p/m</strong></div>
                    <div className={styles.quoteTotal}><span>Nieuwe maandprijs</span><strong>{euro.format(targetRecurringMonthly)} p/m</strong></div>
                  </div>
                ) : (
                  <div className={styles.quoteRows}>
                    {addedModules.map((moduleConfig) => {
                      const includedInPackage = targetIncludedModuleKeys.includes(moduleConfig.key);
                      return (
                        <div key={`add-${moduleConfig.key}`} className={styles.quoteRow}>
                          <span>+</span>
                          <strong>{moduleConfig.name}</strong>
                          <span>
                            {includedInPackage
                              ? `inbegrepen in Smart Trade ${targetPackage.name}`
                              : moduleConfig.monthlyPrice > 0
                                ? `${euro.format(moduleConfig.monthlyPrice)} p/m`
                                : "gratis"}
                          </span>
                          <strong>{includedInPackage ? `${euro.format(0)} p/m` : moduleConfig.monthlyPrice > 0 ? `${euro.format(moduleConfig.monthlyPrice)} p/m` : euro.format(0)}</strong>
                        </div>
                      );
                    })}
                    {removedModules.map((moduleConfig) => <div key={`remove-${moduleConfig.key}`} className={styles.quoteRow}><span>-</span><strong>{moduleConfig.name}</strong><span>uit selectie</span><strong>{moduleConfig.monthlyPrice > 0 ? `-${euro.format(moduleConfig.monthlyPrice)} p/m` : euro.format(0)}</strong></div>)}
                    {!hasModuleSelectionChanges ? <div className="empty-state">Selecteer een extra module of ruil een bestaande module.</div> : null}
                    <div className={styles.quoteRow}><span>=</span><strong>Modulebedrag verschil binnen {selectedPackage.name}</strong><span>{selectedPackage.includedModules} pakketmodules inbegrepen</span><strong>{euro.format(moduleMonthlyDelta)} p/m</strong></div>
                    {renderModuleImplementationRows()}
                    <div className={styles.quoteTotal}><span>Offerte modulewijziging</span><strong>{euro.format(moduleMonthlyDelta)} p/m</strong></div>
                    <div className={styles.quoteTotal}><span>Implementatie modules</span><strong>{euro.format(moduleImplementationTotal)}</strong></div>
                  </div>
                )}
              </div>
            </div>
          )}
        </AssetsSection>

        <AssetsSection key={`assets:customerPortal:${user?.id}`} preference="customerPortal" title="Klantenportaal" enabled={!pinQuote} header={(toggle) => (<div className="top-row">
            <div>
              <div className="eyebrow">Stap 5</div>
              <h2 className="headline">{toggle}</h2>
              <p className="subtext">Selecteer de gewenste klantenportaal-onderdelen voor de offerte.</p>
            </div>
            <div className="icon-badge"><Boxes size={26} /></div>
          </div>)}>

          {!selectedRelation ? (
            <div className="empty-state">Kies eerst een relatie om een klantenportaal-offerte te maken.</div>
          ) : !selectedPackageName ? (
            <div className="empty-state">Geen Smart Trade pakket gevonden voor deze relatie.</div>
          ) : (
            <div className={styles.upsellStack}>
              <div className={styles.moduleGrid}>
                {pricingConfig.customerPortalOptions.map((option) => {
                  const selected = selectedCustomerPortalOptionKeys.includes(option.key);
                  const current = currentCustomerPortalKeys.includes(option.key);
                  return (
                    <label key={option.key} className={`${styles.moduleOption} ${selected ? styles.moduleOptionSelected : ""}`}>
                      <input type="checkbox" checked={selected} onChange={() => handleToggleCustomerPortalOption(option.key)} />
                      <span><strong>{option.name}</strong><small>{euro.format(option.monthlyPrice)} p/m</small></span>
                      {current ? <em>huidig</em> : selected ? <em>geselecteerd</em> : null}
                    </label>
                  );
                })}
              </div>

              <div className={styles.upsellPanel}>
                <div className={styles.upsellSummary}>
                  <div>
                    <div className={styles.assetTitle}>Klantenportaal offerte</div>
                    <div className={styles.assetMeta}>Pakket: Smart Trade {selectedPackageName}</div>
                  </div>
                  <StatusPill tone={selectedCustomerPortalOptions.length > 0 ? "success" : "warning"}>
                    {selectedCustomerPortalOptions.length > 0 ? `${selectedCustomerPortalOptions.length} geselecteerd` : "nog niets geselecteerd"}
                  </StatusPill>
                </div>
                <div className={styles.quoteRows}>
                  {selectedCustomerPortalOptions.length > 0 ? selectedCustomerPortalOptions.map((option) => (
                    <div key={`portal-${option.key}`} className={styles.quoteRow}>
                      <span>1x</span><strong>Klantenportaal - {option.name}</strong><span>{euro.format(option.monthlyPrice)} p/m</span><strong>{euro.format(option.monthlyPrice)} p/m</strong>
                    </div>
                  )) : <div className="empty-state">Selecteer een klantenportaal-onderdeel.</div>}
                </div>
                <div className={styles.quoteTotal}><span>Klantenportaal uitbreiding</span><strong>{euro.format(customerPortalMonthlyTotal)} p/m</strong></div>
              </div>
            </div>
          )}
        </AssetsSection>

        <AssetsSection key={`assets:smartConnect:${user?.id}`} preference="smartConnect" title="Smart Connect" enabled={!pinQuote} header={(toggle) => (<div className="top-row"><div><div className="eyebrow">Stap 6</div><h2 className="headline">{toggle}</h2><p className="subtext">Het aantal connecties wordt uit de Smart Connect tekst gehaald. Offerte-aantal start op 0.</p></div><div className="icon-badge"><Boxes size={26} /></div></div>)}>
          {!selectedRelation ? <div className="empty-state">Kies eerst een relatie om een Smart Connect-offerte te maken.</div> : (
            <div className={styles.upsellPanel}>
              <div className={styles.upsellSummary}><div><div className={styles.assetTitle}>Smart Connect offerte</div><div className={styles.assetMeta}>{selectedPackageName ? `Pakket: Smart Trade ${selectedPackageName}` : "Geen Smart Trade pakket gevonden"}</div></div><StatusPill tone={existingSmartConnectTotal > 0 ? "success" : "warning"}>{existingSmartConnectTotal > 0 ? `${formatConnectionCount(existingSmartConnectTotal)} huidig` : "geen huidige connecties"}</StatusPill></div>
              <div className={styles.moduleSelectionSummary}><div><span>Huidige Smart Connect assets</span><strong>{formatAssetQuantity(existingSmartConnectAssetTotal)}</strong><span>{formatConnectionCount(existingSmartConnectTotal)} totaal</span></div><div><span>Offerte</span><strong>{formatConnectionCount(smartConnectPricing.connectionCount)}</strong><span>Extra aantal start op 0</span></div></div>
              <label className={styles.upsellUserInput}><span>Extra aantal connecties voor offerte</span><NumberStepper ariaLabel="Extra aantal connecties voor offerte" min={0} value={smartConnectConnections} onChange={(nextValue) => setSmartConnectConnections(Math.floor(nextValue))} /></label>
              <div className={styles.quoteRows}>{existingSmartConnectRows.length > 0 ? existingSmartConnectRows.map((row) => <div key={`existing-smart-connect-${row.key}`} className={styles.quoteRow}><span>{row.quantity}x</span><strong>Huidig: Smart Connect {row.connections}</strong><span>{formatConnectionCount(row.connections)} per stuk</span><strong>{formatConnectionCount(row.totalConnections)}</strong></div>) : <div className="empty-state">Geen bestaande Smart Connect assets gevonden.</div>}</div>
              <div className={styles.quoteTotal}><span>Bestaande Smart Connect connecties</span><strong>{formatConnectionCount(existingSmartConnectTotal)}</strong></div>
              <div className={styles.quoteRows}>{smartConnectPricing.baseTier ? <><div className={styles.quoteRow}><span>1x</span><strong>Smart Connect - {formatConnectionCount(smartConnectPricing.baseTier.connections)}</strong><span>staffel voor {formatConnectionCount(smartConnectPricing.connectionCount)}</span><strong>{euro.format(smartConnectPricing.baseTier.monthlyPrice)} p/m</strong></div>{smartConnectPricing.extraConnections > 0 ? <div className={styles.quoteRow}><span>{smartConnectPricing.extraConnections}x</span><strong>Smart Connect extra connectie</strong><span>{euro.format(pricingConfig.smartConnectExtraConnectionPrice)} p/m vanaf 11e</span><strong>{euro.format(smartConnectPricing.extraMonthly)} p/m</strong></div> : null}</> : <div className="empty-state">Vul een extra aantal connecties in voor de offerte.</div>}</div>
              <div className={styles.quoteTotal}><span>Smart Connect offerte</span><strong>{euro.format(smartConnectPricing.monthlyTotal)} p/m</strong></div>
            </div>
          )}
        </AssetsSection>

        </> : null}

        {pinQuote ? (selectedRelation ? <WorldlineQuoteFields value={worldlineQuote} onChange={setWorldlineQuote} /> : <section className="card panel"><div className="empty-state">Kies eerst een relatie om de Worldline-offerte samen te stellen.</div></section>) : <AssetsSection key={`assets:serviceCosts:${user?.id}`} preference="serviceCosts" title="Servicekosten" enabled={!pinQuote} header={(toggle) => (<div className="top-row"><div><div className="eyebrow">{pinQuote ? "Offerte" : "Stap 7"}</div><h2 className="headline">{toggle}</h2><p className="subtext">CCV en Worldline worden herkend op assetclass. Offerte-aantallen starten op 0.</p></div><div className="icon-badge"><Boxes size={26} /></div></div>)}>
          {!selectedRelation ? <div className="empty-state">Kies eerst een relatie om servicekosten te bekijken.</div> : (
            <div className={styles.upsellPanel}>
              <div className={styles.upsellSummary}><div><div className={styles.assetTitle}>Servicekosten offerte</div><div className={styles.assetMeta}>{serviceCostPriceLabel}</div></div><StatusPill tone={existingServiceCostTotal > 0 ? "success" : "warning"}>{existingServiceCostTotal > 0 ? `${existingServiceCostTotal} huidig` : "geen huidige servicekosten"}</StatusPill></div>
              <div className={styles.moduleSelectionSummary}>{serviceCostRows.map((option) => <div key={option.key}><span>{option.name}</span><strong>{option.existingQuantity} huidig</strong><span>{formatAssetClassIds(option.assetClassIds)}</span><label className={styles.upsellUserInput}><span>Extra aantal voor offerte</span><NumberStepper ariaLabel={`Extra aantal voor offerte ${option.name}`} min={0} value={option.offerQuantity} onChange={(nextValue) => handleServiceCostQuantityChange(option.key, String(Math.floor(nextValue)))} /></label></div>)}</div>
              <div className={styles.quoteRows}>{existingServiceCostRows.length > 0 ? existingServiceCostRows.map((option) => <div key={`existing-service-${option.key}`} className={styles.quoteRow}><span>{option.existingQuantity}x</span><strong>Huidig: {option.name}</strong><span>{euro.format(option.annualPrice)} p/j</span><strong>{euro.format(option.existingAnnualTotal)} p/j</strong></div>) : <div className="empty-state">Geen bestaande CCV of Worldline servicekosten gevonden.</div>}</div>
              <div className={styles.quoteTotal}><span>Bestaande servicekosten per jaar</span><strong>{euro.format(existingServiceCostAnnualTotal)} p/j</strong></div>
              <div className={styles.quoteRows}>{selectedServiceCostRows.length > 0 ? selectedServiceCostRows.map((option) => <div key={`service-${option.key}`} className={styles.quoteRow}><span>{option.offerQuantity}x</span><strong>{option.name}</strong><span>{euro.format(option.annualPrice)} p/j</span><strong>{euro.format(option.offerAnnualTotal)} p/j</strong></div>) : <div className="empty-state">Vul een extra aantal in voor CCV of Worldline.</div>}</div>
              <div className={styles.quoteTotal}><span>Servicekosten offerte per jaar</span><strong>{euro.format(serviceCostAnnualTotal)} p/j</strong></div>
            </div>
          )}
        </AssetsSection>}

        {!pinQuote ? <>
        <AssetsSection key={`assets:extraAdministration:${user?.id}`} preference="extraAdministration" title="Extra administratie" enabled={!pinQuote} header={(toggle) => (<div className="top-row"><div><div className="eyebrow">Stap 8</div><h2 className="headline">{toggle}</h2><p className="subtext">Bij support voegen we automatisch één gebruikerssupportcontract per extra administratie toe.</p></div><div className="icon-badge"><Building2 size={26} /></div></div>)}>
          {!selectedRelation || !offerPackage ? <div className="empty-state">Kies eerst een relatie met een Smart Trade pakket.</div> : (
            <div className={styles.upsellPanel}>
              <div className={styles.assetTitle}>Smart Trade {offerPackage.name} extra administratie</div>
              <div className={styles.assetMeta}>Artikel {EXTRA_ADMINISTRATION_ARTICLES[offerPackage.key]}</div>
              <label className={styles.upsellUserInput}><span>Aantal extra administraties</span><NumberStepper ariaLabel="Aantal extra administraties" min={0} value={extraAdministrations} onChange={(value) => setExtraAdministrations(Math.min(1000, Math.max(0, Math.floor(value))))} /></label>
              {extraAdministrations > 0 ? <>
                {!administrationPriceValid ? <div className="empty-state">Geen artikelprijs gevonden voor dit pakket.</div> : null}
                <div className={styles.quoteRows}>{administrationLines.map((line) => <div key={line.label} className={styles.quoteRow}><span>{line.quantity}x</span><strong>{line.label}</strong><span>{euro.format(line.amount / line.quantity)} p/m</span><strong>{euro.format(line.amount)} p/m</strong></div>)}</div>
                {administrationPriceValid ? <div className={styles.quoteTotal}><span>Extra administraties inclusief eventuele support</span><strong>{euro.format(getAssetExpansionTotals(administrationLines).monthly)} p/m</strong></div> : null}
              </> : null}
            </div>
          )}
        </AssetsSection>
        <AssetsSection key={`assets:inspectionAdministration:${user?.id}`} preference="inspectionAdministration" title="Inkijk administratie" enabled={!pinQuote} header={(toggle) => (<div className="top-row"><div><div className="eyebrow">Stap 9</div><h2 className="headline">{toggle}</h2><p className="subtext">Zet de huidige administratie om naar een inkijk administratie. Het pakket blijft hetzelfde. De maandprijs is gelijk aan één extra gebruiker, zonder support.</p></div><div className="icon-badge"><Building2 size={26} /></div></div>)}>
          {!selectedRelation || !selectedPackage ? <div className="empty-state">Kies eerst een relatie met een Smart Trade pakket.</div> : (
            <div className={styles.upsellPanel}>
              <div className={styles.assetTitle}>Smart Trade {selectedPackage.name} inkijk administratie</div>
              <div className={styles.assetMeta}>Artikel {INSPECTION_ADMINISTRATION_ARTICLES[selectedPackage.key]} · Pakket blijft {selectedPackage.name}</div>
              {inspectionNames.length === 1 ? <div className={styles.assetMeta}>Administratie: {inspectionName}</div> : inspectionNames.length > 1 ? <label className={styles.upsellUserInput}><span>Administratie omzetten</span><select value={inspectionName} onChange={(event) => setSelectedInspectionName(event.target.value)}><option value="">Kies een administratie</option>{inspectionNames.map((name) => <option key={name} value={name}>{name}</option>)}</select></label> : <div className="empty-state">Geen administratienaam tussen haakjes gevonden in de bestaande assets van dit pakket.</div>}
              <label className={styles.upsellUserInput}><input type="checkbox" checked={inspectionAdministration} onChange={(event) => setInspectionAdministration(event.target.checked)} /><span>Huidige administratie omzetten naar inkijk administratie</span></label>
              {inspectionAdministration ? <>
                {hasPackageChange ? <div className="empty-state">Inkijk administratie kan niet gecombineerd worden met een pakketwijziging. Herstel eerst de modulekeuze en pakketwijziging. <button type="button" className="button secondary" onClick={handleResetModules}>Huidig pakket behouden</button></div> : null}
                {!inspectionPriceValid ? <div className="empty-state">Geen artikelprijs gevonden voor dit pakket.</div> : null}
                <div className={styles.quoteRows}>{inspectionLines.map((line) => <div key={line.label} className={styles.quoteRow}><span>{line.quantity}x</span><strong>{line.label}</strong><span>{euro.format(line.amount)} p/m</span><strong>{euro.format(line.amount)} p/m</strong></div>)}</div>
                {inspectionPriceValid ? <div className={styles.quoteTotal}><span>Inkijk administratie zonder support</span><strong>{euro.format(inspectionPrice)} p/m</strong></div> : null}
              </> : null}
            </div>
          )}
        </AssetsSection>
        <AssetsSection key={`assets:miscellaneous:${user?.id}`} preference="miscellaneous" title="Diversen" enabled={!pinQuote} header={(toggle) => (<div className="top-row">
            <div>
              <div className="eyebrow">Offerte</div>
              <h2 className="headline">{toggle}</h2>
              <p className="subtext">Voeg een losse eenmalige kostenpost toe, bijvoorbeeld ontwikkelkosten of maatwerk.</p>
            </div>
            <div className="icon-badge"><FileText size={26} /></div>
          </div>)}>

          {!selectedRelation ? (
            <div className="empty-state">Kies eerst een relatie om een losse kostenpost aan de offerte toe te voegen.</div>
          ) : (
            <div className={styles.miscellaneousOfferGrid}>
              <div className={styles.miscellaneousDescription}>
                <PendingAttachmentPicker
                  value={miscellaneousAttachments}
                  onChange={setMiscellaneousAttachments}
                  disabled={transferBusy || Boolean(attachmentDealId)}
                  actionsClassName={styles.miscellaneousChoices}
                  actions={<>
                    <button type="button" className="primary-button" aria-pressed={miscellaneousKind === "development"} onClick={() => setMiscellaneousKind("development")}>Ontwikkeling</button>
                    <button type="button" className="primary-button" aria-pressed={miscellaneousKind === "consultancy"} onClick={() => setMiscellaneousKind("consultancy")}>Consultancy</button>
                  </>}
                />
              </div>
              <label className={`input-wrap ${styles.miscellaneousDescription}`}>
                <span className="input-label">Omschrijving</span>
                <textarea
                  className="textarea"
                  value={miscellaneousDescription}
                  aria-describedby={miscellaneousNeedsChoice ? "miscellaneous-kind-required" : undefined}
                  onChange={(event) => setMiscellaneousDescription(event.target.value)}
                  placeholder={"Bijv. 3 dagen ontwikkelkosten\n\nBeschrijf hier wat wordt ontwikkeld of geleverd."}
                  rows={10}
                />
              </label>
              <label className="input-wrap">
                <span className="input-label">Eenmalige prijs</span>
                <input
                  className="input"
                  inputMode="decimal"
                  value={miscellaneousPrice}
                  onChange={(event) => setMiscellaneousPrice(event.target.value)}
                  placeholder="Bijv. 2160,00"
                />
              </label>
              <label className={`input-wrap ${styles.miscellaneousTravelVisits}`}>
                <span className="input-label">Extra bezoeken (reiskosten)</span>
                <input
                  className="input"
                  type="number"
                  min={0}
                  step={1}
                  value={extraTravelVisits}
                  onChange={(event) => setExtraTravelVisits(Math.max(0, Math.floor(Number(event.target.value) || 0)))}
                />
                <span className="subtext">
                  Boven op de standaard reiskosten: {extraTravelVisits} × {euro.format(travelCostQuote?.pricePerDay ?? 0)}
                  {extraTravelVisits > 0 && !travelCostQuote?.postcodeRow ? " — kies hieronder een postcode voor het tarief." : ""}
                  {extraTravelVisits > 0 && !includeTravelCosts ? " — reiskosten staan uit." : ""}
                </span>
              </label>
              {miscellaneousNeedsChoice ? <p id="miscellaneous-kind-required" className={`${styles.miscellaneousChoiceWarning} ${styles.miscellaneousDescription}`} role="alert">Selecteer Consultancy of Ontwikkeling voor deze omschrijving.</p> : null}
              <div className={styles.miscellaneousOfferTotal}>
                <span>Eenmalige kosten</span>
                <strong>{euro.format(miscellaneousAmount)}</strong>
              </div>
            </div>
          )}
        </AssetsSection>

        <AssetsSection key={`assets:priceComparison:${user?.id}`} preference="priceComparison" title="Complete prijsvergelijking" enabled={!pinQuote} header={(toggle) => (<div className="top-row">
            <div>
              <div className="eyebrow">Offerte</div>
              <h2 className="headline">{toggle}</h2>
              <p className="subtext">{usingLocalAssets
                ? "Schatting op basis van de gesynchroniseerde assets en de standaardprijslijst. Bij opslaan worden de actuele assets en contractprijzen opgehaald."
                : relationCurrentPrices.source === "contracts"
                ? "Huidige prijzen uit de actieve contractregels van alle administraties, inclusief prijsafspraken en kortingen. De gekozen uitbreidingen worden één keer toegevoegd."
                : "Schatting volgens de standaardprijslijst voor alle administraties: contractprijzen ontbreken of zijn onvolledig. De gekozen uitbreidingen worden één keer toegevoegd."}</p>
            </div>
            <div className="icon-badge"><FileText size={26} /></div>
          </div>)}>

          {!selectedRelation || !selectedPackage ? (
            <div className="empty-state">Kies eerst een relatie met een Smart Trade pakket.</div>
          ) : (
            <div className={styles.priceComparison}>
              <div className={styles.priceComparisonGrid}>
                <div className={styles.priceComparisonItem}>
                  <span>Huidige maandprijs</span>
                  <strong>{euro.format(currentCompleteMonthly)} p/m</strong>
                </div>
                <div className={styles.priceComparisonItem}>
                  <span>Uitbreiding per maand</span>
                  <strong>+ {euro.format(assetExpansionTotals.monthly)} p/m</strong>
                </div>
                <div className={`${styles.priceComparisonItem} ${styles.priceComparisonItemHighlight}`}>
                  <span>Nieuwe maandprijs</span>
                  <strong>{euro.format(newCompleteMonthly)} p/m</strong>
                </div>
              </div>

              <div className={styles.priceComparisonBreakdown}>
                <div><span>Huidige pakketten, gebruikers, support en modules</span><strong>{euro.format(relationCurrentPrices.packageMonthly)} p/m</strong></div>
                <div><span>Huidige klantportalen</span><strong>{euro.format(relationCurrentPrices.customerPortalMonthly)} p/m</strong></div>
                <div><span>Huidig Smart Connect</span><strong>{euro.format(relationCurrentPrices.smartConnectMonthly)} p/m</strong></div>
              </div>

              {(currentCompleteAnnual > 0 || newCompleteAnnual > 0) ? (
                <div className={styles.priceComparisonRow}>
                  <span>Servicekosten per jaar</span>
                  <span>Huidig {euro.format(currentCompleteAnnual)}</span>
                  <span>Uitbreiding + {euro.format(assetExpansionTotals.annual)}</span>
                  <strong>Nieuw {euro.format(newCompleteAnnual)} p/j</strong>
                </div>
              ) : null}

              <div className={styles.priceComparisonRow}>
                <span>Eenmalige kosten</span>
                <span>Setup, diversen en correctie {euro.format(assetExpansionTotals.once)}</span>
                <span>Reiskosten {euro.format(travelCostTotal)}</span>
                <strong>Totaal {euro.format(assetExpansionTotals.once + travelCostTotal)}</strong>
              </div>
            </div>
          )}
        </AssetsSection>

        <AssetsSection key={`assets:implementationTravel:${user?.id}`} preference="implementationTravel" title="Implementatie en reiskosten" enabled={!pinQuote} header={(toggle) => (<div className="top-row">
            <div>
              <div className="eyebrow">Offerte</div>
              <h2 className="headline">{toggle}</h2>
              <p className="subtext">Bereken de reiskosten voor de implementatie op basis van de eerste twee cijfers van de postcode.</p>
            </div>
            <div className="icon-badge"><MapPin size={26} /></div>
          </div>)}>

          {!selectedRelation ? (
            <div className="empty-state">Kies eerst een relatie om reiskosten te berekenen.</div>
          ) : (
            <>
              <div className="field-grid-2 extra-user-correction">
                <label className="input-wrap">
                  <span className="input-label">Correctie implementatie (€)</span>
                  <NumberStepper
                    ariaLabel="Correctie implementatie"
                    value={implementationAdjustment}
                    onChange={setImplementationAdjustment}
                  />
                </label>
              </div>
              <div className="calculator-module-grid travel-toggle-grid">
                <label className={`calculator-module-card travel-toggle-card ${effectiveIncludeTravelCosts ? "active" : ""}`}>
                  <input
                    type="checkbox"
                    checked={effectiveIncludeTravelCosts}
                    disabled={!canCalculateTravelCosts}
                    onChange={(event) => setIncludeTravelCosts(event.target.checked)}
                  />
                  <span className="calculator-module-main">
                    <strong>{canCalculateTravelCosts ? "Prijs implementatie inclusief reiskosten" : "Geen reiskosten voor geselecteerde modules"}</strong>
                    <span>
                      {canCalculateTravelCosts
                        ? `${formatDays(totalTravelVisits)} x ${euro.format(travelCostQuote?.pricePerDay ?? 0)}`
                        : "Deze modules worden op afstand ingesteld"}
                    </span>
                  </span>
                  <span className="calculator-module-state">
                    {canCalculateTravelCosts ? (effectiveIncludeTravelCosts ? "Aan" : "Uit") : "Niet nodig"}
                  </span>
                </label>
              </div>

              <div className="travel-cost-layout">
                <label className="input-wrap travel-postcode-field">
                  <span className="input-label">Postcode eerste 2 cijfers</span>
                  <input
                    className="input"
                    inputMode="numeric"
                    maxLength={2}
                    value={travelPostcodePrefix}
                    onChange={(event) => {
                      travelPostcodeManuallyEditedRef.current = true;
                      setLoadingRelationPostcode(false);
                      setTravelPostcodePrefix(normalizePostcodePrefix(event.target.value));
                    }}
                    placeholder="Bijv. 22"
                  />
                </label>

                <div className="input-wrap travel-price-summary">
                  <span className="input-label">Prijs</span>
                  <div className="summary-list">
                    <div>
                      <span>Regio</span>
                      <strong>{travelCostQuote?.postcodeRow ? travelCostQuote.postcodeRow.region : "-"}</strong>
                    </div>
                    <div>
                      <span>Omschrijving</span>
                      <strong>{travelCostQuote?.postcodeRow?.description ?? "Geen postcode gekozen"}</strong>
                    </div>
                    <div>
                      <span>Prijs per dag</span>
                      <strong>{euro.format(travelCostQuote?.pricePerDay ?? 0)}</strong>
                    </div>
                    <div className="total-row">
                      <span>
                        {effectiveIncludeTravelCosts && travelCostQuote
                          ? `Reiskosten (${Math.ceil(totalTravelVisits)} ${Math.ceil(totalTravelVisits) === 1 ? "afspraak" : "afspraken"} op locatie)`
                          : "Reiskosten"}
                      </span>
                      <strong>{euro.format(travelCostTotal)}</strong>
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}
        </AssetsSection>

        </> : null}

        <section className="card panel">
          <div className="top-row">
            <div>
              <div className="eyebrow">Offerte</div>
              <h2 className="headline">Toelichting offerte</h2>
              <p className="subtext">Schrijf hier de begeleidende tekst die de klant op de offerte leest.</p>
            </div>
            <div className="icon-badge"><FileText size={26} /></div>
          </div>

          {!selectedRelation ? (
            <div className="empty-state">Kies eerst een relatie om een toelichting voor de offerte te schrijven.</div>
          ) : (
            <label className="input-wrap">
              <span className="input-label">Begeleidende tekst</span>
              <textarea
                className="textarea"
                value={offerGuidance}
                onChange={(event) => setOfferGuidance(event.target.value)}
                placeholder="Bijvoorbeeld: Met deze uitbreiding kunnen jullie..."
                rows={6}
              />
            </label>
          )}
        </section>

        {renderTransferActionPanel()}
        </>}
      </div>
    </div>
  );
}
