import type { DealRecord } from "@/lib/supabase";

export type PackageKey = "lite" | "starter" | "basic" | "premium" | "enterprise";

type PackageAssetClasses = {
  license: number;
  extraUser: number;
  extraAdministration: number;
  inspectionAdministration: number;
  chauffeurExtraUser: number;
  planningAppUser: number;
  support: number;
  supportExtraUser: number;
  chauffeurSupportExtraUser: number;
  customerPortal: Record<string, number>;
  modules: Partial<Record<string, number>>;
  smartConnect: {
    one: number;
    three: number;
    five: number;
    ten: number;
    extra: number;
    suiteMkb: number;
    twinfield: number;
  };
};

export type DealAssetPlanItem = {
  key: string;
  assetClassId: number;
  name: string;
  source: string;
  replacesAssetId?: number;
};

export type DealAssetPlan = {
  packageKey: PackageKey | null;
  items: DealAssetPlanItem[];
  warnings: string[];
  packageSwitch?: { from: PackageKey; to: PackageKey };
};

const PACKAGE_LABELS: Record<PackageKey, string> = {
  lite: "Lite",
  starter: "Starter",
  basic: "Basic",
  premium: "Premium",
  enterprise: "Enterprise",
};

// Assetklasse-ID's uit Assets.xlsx en bevestigde extra-administratieklassen. De IDs zijn bewust hier vastgelegd, zodat
// een offerte altijd met de juiste Smart Trade-assetklasse wordt verwerkt.
const PACKAGE_ASSET_CLASSES: Record<PackageKey, PackageAssetClasses> = {
  lite: {
    extraAdministration: 116,
    inspectionAdministration: 191,
    license: 30,
    extraUser: 32,
    chauffeurExtraUser: 198,
    planningAppUser: 285,
    support: 31,
    supportExtraUser: 33,
    chauffeurSupportExtraUser: 197,
    customerPortal: {
      facturenBetalen: 41,
      offertesOrdersMaken: 42,
      offertesInzienGoedkeuren: 40,
      assortiment: 39,
    },
    modules: {
      assets: 120,
      chauffeurs: 121,
      contracten: 122,
      digitaleOndertekening: 123,
      kassa: 125,
      leverschema: 404,
      mailchimp: 126,
      hoveniersapp: 124,
      planningsapp: 124,
      powerbi: 127,
      rapportage: 128,
      scanHerken: 129,
      statistiekenPlus: 411,
      terrein: 130,
      ticketing: 131,
      verhuur: 132,
      voorraad: 133,
    },
    smartConnect: { one: 44, three: 46, five: 47, ten: 49, extra: 45, suiteMkb: 351, twinfield: 397 },
  },
  starter: {
    extraAdministration: 118,
    inspectionAdministration: 193,
    license: 22,
    extraUser: 24,
    chauffeurExtraUser: 202,
    planningAppUser: 287,
    support: 23,
    supportExtraUser: 25,
    chauffeurSupportExtraUser: 201,
    customerPortal: {
      facturenBetalen: 52,
      offertesOrdersMaken: 51,
      offertesInzienGoedkeuren: 53,
      assortiment: 54,
    },
    modules: {
      assets: 134,
      chauffeurs: 135,
      contracten: 136,
      digitaleOndertekening: 137,
      kassa: 139,
      leverschema: 406,
      mailchimp: 140,
      hoveniersapp: 138,
      planningsapp: 138,
      powerbi: 141,
      rapportage: 142,
      scanHerken: 143,
      statistiekenPlus: 412,
      terrein: 144,
      ticketing: 145,
      verhuur: 146,
      voorraad: 147,
    },
    smartConnect: { one: 87, three: 85, five: 84, ten: 82, extra: 86, suiteMkb: 350, twinfield: 396 },
  },
  basic: {
    extraAdministration: 115,
    inspectionAdministration: 190,
    license: 26,
    extraUser: 28,
    chauffeurExtraUser: 200,
    planningAppUser: 283,
    support: 27,
    supportExtraUser: 29,
    chauffeurSupportExtraUser: 199,
    customerPortal: {
      facturenBetalen: 56,
      offertesOrdersMaken: 55,
      offertesInzienGoedkeuren: 57,
      assortiment: 58,
    },
    modules: {
      assets: 148,
      chauffeurs: 149,
      contracten: 150,
      digitaleOndertekening: 151,
      kassa: 153,
      leverschema: 407,
      mailchimp: 154,
      hoveniersapp: 152,
      planningsapp: 152,
      powerbi: 155,
      rapportage: 156,
      scanHerken: 157,
      statistiekenPlus: 413,
      terrein: 158,
      ticketing: 159,
      verhuur: 160,
      voorraad: 161,
    },
    smartConnect: { one: 93, three: 91, five: 90, ten: 88, extra: 92, suiteMkb: 349, twinfield: 395 },
  },
  premium: {
    extraAdministration: 117,
    inspectionAdministration: 192,
    license: 18,
    extraUser: 20,
    chauffeurExtraUser: 204,
    planningAppUser: 286,
    support: 19,
    supportExtraUser: 21,
    chauffeurSupportExtraUser: 203,
    customerPortal: {
      facturenBetalen: 60,
      offertesOrdersMaken: 59,
      offertesInzienGoedkeuren: 61,
      assortiment: 62,
    },
    modules: {
      assets: 162,
      chauffeurs: 163,
      contracten: 164,
      digitaleOndertekening: 165,
      kassa: 167,
      leverschema: 408,
      mailchimp: 168,
      hoveniersapp: 166,
      planningsapp: 166,
      partijregistratie: 360,
      powerbi: 169,
      rapportage: 170,
      scanHerken: 171,
      statistiekenPlus: 414,
      terrein: 172,
      ticketing: 173,
      verhuur: 174,
      voorraad: 175,
      prijsstaffels: 353,
    },
    smartConnect: { one: 99, three: 97, five: 96, ten: 94, extra: 98, suiteMkb: 348, twinfield: 394 },
  },
  enterprise: {
    extraAdministration: 119,
    inspectionAdministration: 194,
    license: 34,
    extraUser: 36,
    chauffeurExtraUser: 196,
    planningAppUser: 284,
    support: 35,
    supportExtraUser: 37,
    chauffeurSupportExtraUser: 195,
    customerPortal: {
      facturenBetalen: 64,
      offertesOrdersMaken: 63,
      offertesInzienGoedkeuren: 65,
      assortiment: 66,
    },
    modules: {
      assets: 176,
      chauffeurs: 177,
      contracten: 178,
      digitaleOndertekening: 179,
      kassa: 181,
      leverschema: 409,
      mailchimp: 182,
      hoveniersapp: 180,
      planningsapp: 180,
      partijregistratie: 336,
      powerbi: 183,
      rapportage: 184,
      scanHerken: 185,
      statistiekenPlus: 415,
      terrein: 186,
      ticketing: 187,
      verhuur: 188,
      voorraad: 189,
      prijsstaffels: 352,
    },
    smartConnect: { one: 105, three: 103, five: 102, ten: 100, extra: 104, suiteMkb: 347, twinfield: 393 },
  },
};

const MODULE_LABELS: Record<string, string> = {
  assets: "Assets",
  chauffeurs: "Chauffeurs automatisering",
  contracten: "Contracten",
  digitaleOndertekening: "Digitaal ondertekenen",
  kassa: "Kassa",
  leverschema: "Leverschema",
  mailchimp: "Mailchimp",
  hoveniersapp: "Planningsapp",
  planningsapp: "Planningsapp",
  partijregistratie: "Partijregistratie",
  powerbi: "Power BI",
  rapportage: "Rapportage",
  scanHerken: "Scan & Herken",
  statistiekenPlus: "Statistieken Plus",
  terrein: "Terrein automatisering",
  ticketing: "Ticketing",
  verhuur: "Verhuur",
  voorraad: "Voorraad",
  prijsstaffels: "Uitgebreide prijsstaffels",
  suiteMkb: "Suite MKB koppeling",
};

const PORTAL_LABELS: Record<string, string> = {
  facturenBetalen: "Facturen betalen",
  offertesOrdersMaken: "Offertes en orders maken",
  offertesInzienGoedkeuren: "Offertes inzien en goedkeuren",
  assortiment: "Assortiment",
};

const SERVICE_COST_ASSET_CLASSES = { ccv: 114, worldline: 113 };

function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value === "string") {
    try {
      return asRecord(JSON.parse(value));
    } catch {
      return {};
    }
  }

  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function asArray(value: unknown) {
  if (typeof value === "string") {
    try {
      return asArray(JSON.parse(value));
    } catch {
      return [];
    }
  }

  return Array.isArray(value) ? value : [];
}

function positiveInteger(value: unknown) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? Math.floor(number) : 0;
}

function packageKeyForDeal(deal: Pick<DealRecord, "package_key" | "calculator_inputs" | "package_name">): PackageKey | null {
  const inputs = asRecord(deal.calculator_inputs);
  const candidates = [deal.package_key, inputs.selectedPackage, deal.package_name]
    .filter((value): value is string => typeof value === "string")
    .map((value) => value.trim().toLowerCase());

  for (const candidate of candidates) {
    const match = (Object.keys(PACKAGE_LABELS) as PackageKey[]).find((key) =>
      candidate === key || candidate.includes(`smart trade ${key}`),
    );
    if (match) return match;
  }

  return null;
}

function moduleQuantities(deal: Pick<DealRecord, "modules" | "calculator_inputs">) {
  const quantities = new Map<string, number>();
  const inputs = asRecord(deal.calculator_inputs);
  const canonicalModuleKey = (key: string) => key === "planningsapp" ? "hoveniersapp" : key;

  for (const [key, value] of Object.entries(asRecord(inputs.quantities))) {
    const quantity = positiveInteger(value);
    const moduleKey = canonicalModuleKey(key);
    if (moduleKey && quantity > 0) quantities.set(moduleKey, quantity);
  }

  for (const value of asArray(deal.modules)) {
    const row = asRecord(value);
    const key = typeof row.key === "string" ? canonicalModuleKey(row.key.trim()) : "";
    const quantity = positiveInteger(row.qty ?? row.quantity ?? 1);
    if (key && quantity > 0) quantities.set(key, Math.max(quantities.get(key) ?? 0, quantity));
  }

  return quantities;
}

function addRepeated(
  items: DealAssetPlanItem[],
  key: string,
  assetClassId: number,
  name: string,
  quantity: number,
  source: string,
) {
  for (let index = 0; index < quantity; index += 1) {
    items.push({
      key: `${key}:${index + 1}`,
      assetClassId,
      name,
      source,
    });
  }
}

function smartConnectTier(connections: number) {
  if (connections <= 0) return null;
  if (connections <= 1) return { tier: "one" as const, label: "1 connectie", capacity: 1 };
  if (connections <= 3) return { tier: "three" as const, label: "3 connecties", capacity: 3 };
  if (connections <= 5) return { tier: "five" as const, label: "5 connecties", capacity: 5 };
  return { tier: "ten" as const, label: "10 connecties", capacity: 10 };
}

export function getDealPackageSwitch(deal: Pick<DealRecord, "package_key" | "package_name" | "calculator_inputs">) {
  const expansion = asRecord(asRecord(deal.calculator_inputs).assetsExpansion);
  const lines = asArray(expansion.lines).map(asRecord).filter(line => line.group === "Pakket" && line.cadence === "monthly");
  if (lines.length !== 1) return undefined;
  const match = String(lines[0].label).match(/^Pakketadvies: (?:Smart Trade )?(Lite|Starter|Basic|Premium|Enterprise) naar (?:Smart Trade )?(Lite|Starter|Basic|Premium|Enterprise)$/i);
  if (!match) return undefined;
  const from = match[1].toLowerCase() as PackageKey;
  const to = match[2].toLowerCase() as PackageKey;
  if (from === to || to !== packageKeyForDeal(deal)) return undefined;
  return { from, to };
}

// Map by semantic role, never by the numerical distance between class IDs.
export function packageSwitchClass(from: PackageKey, to: PackageKey, assetClassId: number) {
  const flatten = (classes: PackageAssetClasses): Array<[string, number]> => Object.entries(classes).flatMap(([key, value]) =>
    typeof value === "number" ? [[key, value] as [string, number]]
      : Object.entries(value).map(([child, id]) => [`${key}.${child}`, id] as [string, number]));
  const source = flatten(PACKAGE_ASSET_CLASSES[from]);
  const target = new Map(flatten(PACKAGE_ASSET_CLASSES[to]));
  const roles = source.filter(([, id]) => id === assetClassId).map(([role]) => role);
  if (!roles.length) return null;
  const ids = new Set(roles.map(role => target.get(role)));
  if (ids.size !== 1 || ids.has(undefined)) throw new Error(`Geen eenduidige doelklasse voor assetklasse ${assetClassId}.`);
  return { assetClassId: [...ids][0]!, isLicense: roles.includes("license") };
}

function buildBaseDealAssetPlan(deal: Pick<DealRecord, "package_key" | "package_name" | "calculator_inputs" | "modules">): DealAssetPlan {
  const inputs = asRecord(deal.calculator_inputs);
  const packageKey = packageKeyForDeal(deal);
  const warnings: string[] = [];

  if ((inputs.quoteLayout === "assets-expansion" || inputs.quoteLayout === "miscellaneous") || inputs.assetsExpansion) {
    const classes = packageKey ? PACKAGE_ASSET_CLASSES[packageKey] : null;
    const expansion = asRecord(inputs.assetsExpansion);
    const lines = asArray(expansion.lines).map(asRecord);
    // Older quotes from the Worldline form may have a custom service label.
    const legacyWorldlineQuote = lines.length === 3
      && lines.filter(line => line.group === "Producten" && line.cadence === "once").length === 2
      && lines.some(line => line.group === "Producten" && line.label === "Setupkosten plug & play");
    const items: DealAssetPlanItem[] = [];
    const packageSwitch = getDealPackageSwitch(deal);
    for (const [index, line] of lines.entries()) {
      if (line.cadence === "once") continue;
      const label = String(line.label ?? "");
      const group = String(line.group ?? "");
      const quantity = Number(line.quantity);
      if (group === "Servicekosten") {
        const key = line.serviceCostKey ?? (
          /^ccv (?:servicekosten|servicecontract(?:en)?)\b/i.test(label.trim()) ? "ccv"
            : /^worldline (?:servicekosten|servicecontract(?:en)?)\b/i.test(label.trim()) || legacyWorldlineQuote ? "worldline"
            : null
        );
        if (line.cadence === "annual" && (key === "ccv" || key === "worldline")
          && label.trim() && Number.isSafeInteger(quantity) && quantity >= 1 && quantity <= 1000) {
          addRepeated(items, `expansion-${index}`, SERVICE_COST_ASSET_CLASSES[key], label.trim(), quantity, group);
        } else {
          warnings.push(`${label}: deze uitbreiding moet handmatig worden verwerkt; er wordt hiervoor geen asset aangemaakt.`);
        }
        continue;
      }
      if (!packageKey || !classes) continue;
      if (group === "Pakket" && packageSwitch) {
        const quantities = moduleQuantities(deal);
        if (!quantities.size) {
          const note = String(line.note ?? "").replace(/^[^:]+:\s*/, "");
          for (const label of note.split(", ").filter(Boolean)) {
            const key = Object.keys(MODULE_LABELS).find(key => MODULE_LABELS[key].toLowerCase() === label.trim().toLowerCase());
            if (key) quantities.set(key, 1);
            else warnings.push(`Module ${label} van de pakketwissel is niet herkend.`);
          }
        }
        for (const [key, count] of quantities) {
          const id = key === "suiteMkb" ? classes.smartConnect.suiteMkb : classes.modules[key];
          if (!id || count > 1000) { warnings.push(`Module ${key} kan niet automatisch worden verwerkt.`); continue; }
          addRepeated(items, `package-module-${key}`, id,
            `Smart Trade ${PACKAGE_LABELS[packageKey]} ${key === "suiteMkb" ? "connect Suite MKB" : `module - ${MODULE_LABELS[key]}`}`, count, "Pakketwissel: nieuwe module");
        }
        continue;
      }
      if (group === "Modules") {
        // Existing expansion quotes combine multiple modules in one display line.
        // Keep the original key for single-module lines to preserve creation history.
        const labels = label.startsWith("Module-uitbreiding: ")
          ? label.slice("Module-uitbreiding: ".length).split(", ")
          : [label];
        for (const moduleLabel of labels) {
          const key = Object.keys(MODULE_LABELS).find(key => MODULE_LABELS[key].toLowerCase() === moduleLabel.trim().toLowerCase());
          const assetClass = key === "suiteMkb" ? classes.smartConnect.suiteMkb : key ? classes.modules[key] : undefined;
          if (!assetClass || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 1000) {
            warnings.push(`${moduleLabel}: deze uitbreiding moet handmatig worden verwerkt; er wordt hiervoor geen asset aangemaakt.`);
            continue;
          }
          addRepeated(items, labels.length === 1 ? `expansion-${index}` : `expansion-${index}-${key}`, assetClass, `Smart Trade ${PACKAGE_LABELS[packageKey]} ${key === "suiteMkb" ? "connect Suite MKB" : `module - ${MODULE_LABELS[key!]}`}`, quantity, group);
        }
        continue;
      }
      let assetClass: number | undefined;
      let assetName = label;
      if (group === "Klantenportaal") {
        const key = Object.keys(PORTAL_LABELS).find(key => label.toLowerCase() === `smart trade - ${PORTAL_LABELS[key]}`.toLowerCase());
        if (key) assetClass = classes.customerPortal[key];
      } else if (group === "Gebruikers" && label === `Smart Trade ${PACKAGE_LABELS[packageKey]} Extra gebruiker`) assetClass = classes.extraUser;
      else if (group === "Gebruikers" && label === `Smart Trade ${PACKAGE_LABELS[packageKey]} Supportcontract Extra gebruiker`) assetClass = classes.supportExtraUser;
      else if (group === "Inkijk administratie" && quantity === 1 && (
        label === `Smart Trade ${PACKAGE_LABELS[packageKey]} inkijk administratie`
        || (label.startsWith(`Smart Trade ${PACKAGE_LABELS[packageKey]} inkijk administratie (`) && label.endsWith(")"))
      )) assetClass = classes.inspectionAdministration;
      else if (group === "Extra administratie" && label === `Smart Trade ${PACKAGE_LABELS[packageKey]} extra administratie`) assetClass = classes.extraAdministration;
      else if (group === "Extra administratie" && label === `Smart Trade ${PACKAGE_LABELS[packageKey]} Supportcontract Extra gebruiker`) assetClass = classes.supportExtraUser;
      else if (group === "Chauffeursmodule" && label === "Licentie extra gebruiker (chauffeursmodule)") assetClass = classes.chauffeurExtraUser;
      else if (group === "Chauffeursmodule" && label === "Supportcontract extra gebruiker (chauffeursmodule)") assetClass = classes.chauffeurSupportExtraUser;
      if (!assetClass || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 1000) {
        warnings.push(`${label}: deze uitbreiding moet handmatig worden verwerkt; er wordt hiervoor geen asset aangemaakt.`);
        continue;
      }
      const prefix = `Smart Trade ${PACKAGE_LABELS[packageKey]}`;
      if (assetClass === classes.extraUser) assetName = `${prefix} licentie extra gebruiker`;
      else if (assetClass === classes.supportExtraUser) assetName = `${prefix} supportcontract extra gebruiker`;
      else if (assetClass === classes.chauffeurExtraUser) assetName = `${prefix} licentie extra gebruiker (chauffeursmodule)`;
      else if (assetClass === classes.chauffeurSupportExtraUser) assetName = `${prefix} supportcontract extra gebruiker (chauffeursmodule)`;
      else if (group === "Klantenportaal") {
        const key = Object.keys(classes.customerPortal).find(key => classes.customerPortal[key] === assetClass);
        if (key) assetName = `${prefix} klantportaal - ${PORTAL_LABELS[key]}`;
      }
      addRepeated(items, `expansion-${index}`, assetClass, assetName, quantity, group);
    }
    if (!packageKey && (items.length === 0 || lines.some(line => line.cadence !== "once" && line.group !== "Servicekosten"))) {
      warnings.unshift("Het pakket van de uitbreiding is niet herkend.");
    }
    return {packageKey,items,warnings, ...(packageSwitch ? { packageSwitch } : {})};
  }

  if (!packageKey) {
    return {
      packageKey: null,
      items: [],
      warnings: ["Het Smart Trade-pakket van deze deal is niet herkend."],
    };
  }

  const assetClasses = PACKAGE_ASSET_CLASSES[packageKey];
  const packageLabel = PACKAGE_LABELS[packageKey];
  const items: DealAssetPlanItem[] = [];
  const includeSupport = inputs.includeSupport !== false && inputs.includeSupport !== "false";
  const extraUsers = positiveInteger(inputs.extraUsers);
  const chauffeurExtraUsers = positiveInteger(inputs.chauffeurExtraUsers);
  const planningAppUsers = positiveInteger(inputs.planningAppUsers);
  const extraAdministrations = Math.min(1000, positiveInteger(inputs.extraAdministrations));
  addRepeated(items, "extra-administration", assetClasses.extraAdministration, `Smart Trade ${packageLabel} extra administratie`, extraAdministrations, "Extra administratie");
  if (includeSupport) {
    addRepeated(items, "support-extra-administration", assetClasses.supportExtraUser, `Smart Trade ${packageLabel} supportcontract extra gebruiker`, extraAdministrations, "Extra administratie");
  }

  addRepeated(items, "license", assetClasses.license, `Smart Trade ${packageLabel} licentie`, 1, "Licentie");

  addRepeated(
    items,
    "extra-user",
    assetClasses.extraUser,
    `Smart Trade ${packageLabel} licentie extra gebruiker`,
    extraUsers,
    "Extra gebruikers",
  );
  addRepeated(
    items,
    "chauffeur-extra-user",
    assetClasses.chauffeurExtraUser,
    `Smart Trade ${packageLabel} licentie extra gebruiker (chauffeursmodule)`,
    chauffeurExtraUsers,
    "Chauffeursmodule",
  );
  addRepeated(
    items,
    "planning-app-user",
    assetClasses.planningAppUser,
    `Smart Trade ${packageLabel} licentie planningsapp gebruiker`,
    planningAppUsers,
    "Planningsapp",
  );

  if (includeSupport) {
    addRepeated(items, "support", assetClasses.support, `Smart Trade ${packageLabel} supportcontract`, 1, "Support");
    addRepeated(
      items,
      "support-extra-user",
      assetClasses.supportExtraUser,
      `Smart Trade ${packageLabel} supportcontract extra gebruiker`,
      extraUsers,
      "Support",
    );
    addRepeated(
      items,
      "support-chauffeur-extra-user",
      assetClasses.chauffeurSupportExtraUser,
      `Smart Trade ${packageLabel} supportcontract extra gebruiker (chauffeursmodule)`,
      chauffeurExtraUsers,
      "Support chauffeursmodule",
    );
  }

  for (const [moduleKey, quantity] of moduleQuantities(deal)) {
    if (moduleKey === "suiteMkb") {
      addRepeated(
        items,
        "smart-connect-suite-mkb",
        assetClasses.smartConnect.suiteMkb,
        `Smart Trade ${packageLabel} connect Suite MKB`,
        quantity,
        "Suite MKB koppeling",
      );
      continue;
    }

    const assetClassId = assetClasses.modules[moduleKey];
    if (!assetClassId) {
      const label = MODULE_LABELS[moduleKey] ?? moduleKey;
      warnings.push(`${label} heeft geen gekoppelde assetklasse en moet handmatig worden aangemaakt.`);
      continue;
    }

    const moduleLabel = MODULE_LABELS[moduleKey] ?? moduleKey;
    addRepeated(
      items,
      `module-${moduleKey}`,
      assetClassId,
      `Smart Trade ${packageLabel} module - ${moduleLabel}`,
      quantity,
      `Module ${moduleLabel}`,
    );
  }

  for (const optionKey of asArray(inputs.customerPortalOptionKeys)) {
    if (typeof optionKey !== "string") continue;
    const assetClassId = assetClasses.customerPortal[optionKey];
    if (!assetClassId) {
      warnings.push(`Klantportaaloptie ${optionKey} heeft geen gekoppelde assetklasse.`);
      continue;
    }

    const optionLabel = PORTAL_LABELS[optionKey] ?? optionKey;
    addRepeated(
      items,
      `customer-portal-${optionKey}`,
      assetClassId,
      `Smart Trade ${packageLabel} klantportaal - ${optionLabel}`,
      1,
      "Klantportaal",
    );
  }

  const smartConnectConnections = positiveInteger(inputs.smartConnectConnections);
  const tier = smartConnectTier(smartConnectConnections);
  if (tier) {
    addRepeated(
      items,
      `smart-connect-${tier.tier}`,
      assetClasses.smartConnect[tier.tier],
      `Smart Trade ${packageLabel} connect ${tier.label}`,
      1,
      "Smart Connect",
    );

    if (smartConnectConnections > tier.capacity) {
      addRepeated(
        items,
        "smart-connect-extra",
        assetClasses.smartConnect.extra,
        `Smart Trade ${packageLabel} connect 1 extra connectie`,
        smartConnectConnections - tier.capacity,
        "Smart Connect",
      );
    }
  }

  return { packageKey, items, warnings };
}

export function buildDealAssetPlan(
  deal: Pick<DealRecord, "package_key" | "package_name" | "calculator_inputs" | "modules">,
  administrationName?: string | null,
): DealAssetPlan {
  const plan = buildBaseDealAssetPlan(deal);
  const administration = (administrationName || deal.calculator_inputs?.assetsExpansion?.administrationName)?.trim().replace(/\s+/g, " ");

  return {
    ...plan,
    items: plan.items.map(item => {
      const extraAdministrationMatch = /^(?:support-)?extra-administration:(\d+)$/.exec(item.key);
      const rawExtraName = extraAdministrationMatch
        ? deal.calculator_inputs?.extraAdministrationNames?.[Number(extraAdministrationMatch[1]) - 1]
        : undefined;
      const extraName = typeof rawExtraName === "string" ? rawExtraName.trim().replace(/\s+/g, " ") : "";
      const itemAdministration = extraName || administration;
      if (!itemAdministration) return item;
      // Inkijk-offerteregels bevatten de administratienaam al; voeg deze maar één keer toe.
      const name = item.source === "Inkijk administratie"
        ? item.name.replace(/(inkijk administratie)(?: \(.*\))?$/, "$1")
        : item.name;
      return { ...item, name: `${name} (${itemAdministration})` };
    }),
  };
}

export function normalizeAssetName(value: string) {
  return value.trim().replace(/\s+/g, " ").toLocaleLowerCase("nl-NL");
}

export function nextAvailableAssetName(baseName: string, usedNames: Set<string>) {
  const cleanName = baseName.trim().replace(/\s+/g, " ");
  if (!cleanName) return baseName;

  if (!usedNames.has(normalizeAssetName(cleanName))) {
    usedNames.add(normalizeAssetName(cleanName));
    return cleanName;
  }

  for (let suffix = 2; suffix < 1000; suffix += 1) {
    const candidate = `${cleanName} (${suffix})`;
    if (!usedNames.has(normalizeAssetName(candidate))) {
      usedNames.add(normalizeAssetName(candidate));
      return candidate;
    }
  }

  throw new Error(`Er konden geen unieke assetnamen meer worden gemaakt voor ${cleanName}.`);
}

// Reuse the same class IDs as the order flow, including custom asset names.
function classIds(value: unknown): number[] {
  if (typeof value === "number") return [value];
  return value && typeof value === "object" ? Object.values(value).flatMap(classIds) : [];
}
const smartTradeClasses = new Set(classIds(PACKAGE_ASSET_CLASSES));

export function assetProvider(asset: { assetClassId?: string | null; assetClass?: string | null; name?: string }) {
  const id = Number(asset.assetClassId);
  if (id === SERVICE_COST_ASSET_CLASSES.ccv) return "CCV";
  if (id === SERVICE_COST_ASSET_CLASSES.worldline || id === 401) return "Worldline";
  if (smartTradeClasses.has(id)) return "Smart Trade";
  // Hosting, domain names and certificates can mention a payment provider in a URL.
  if (/^(?:hosting\b|domeinnaam\b|ssl[ -]?certificaat\b)/i.test(asset.assetClass?.trim() ?? "")) return null;
  for (const label of [asset.assetClass, asset.name]) {
    if (/\bworld[ -]?line\b/i.test(label ?? "")) return "Worldline";
    if (/\bccv\b/i.test(label ?? "")) return "CCV";
    if (/\bsmart[ -]?trade\b/i.test(label ?? "")) return "Smart Trade";
  }
  return null;
}
