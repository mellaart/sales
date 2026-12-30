import type { ModuleConfig, PricingResult } from "@/lib/pricing";
import { euro, IMPLEMENTATION_DAY_RATE } from "@/lib/pricing";
import type { ExpansionWorkItemConfig } from "@/lib/price-config";
import type { QuoteLayoutKey } from "@/lib/quote-layouts";
import type { AssetExpansionSummary } from "@/lib/supabase";
import {
  DEFAULT_DEVELOPMENT_HOURLY_RATE,
  type DevelopmentLine,
} from "@/lib/development-lines";

export type OfferModule = {
  key: string;
  name: string;
  monthlyPrice: number;
  qty: number;
  total: number;
  noPackageSwitch?: boolean;
  requiresTravel?: boolean;
  workItems?: string[];
};

export type OfferMonthlyRow = {
  amount: string;
  description: string;
  price: number;
  total: number;
};

export type OfferTemplateInput = {
  quoteTitle: string;
  customerName: string;
  contactName: string;
  salesName: string;
  salesEmail?: string;
  salesPhone?: string;
  salesTitle?: string;
  salesWorkdays?: string;
  notes?: string;
  includeVat: boolean;
  totalUsers: number;
  extraUsers?: number;
  chauffeurExtraUsers?: number;
  planningAppUsers?: number;
  planningAppUserMonthly?: number;
  selectedModules: OfferModule[];
  extraMonthlyRows?: OfferMonthlyRow[];
  developmentLines?: DevelopmentLine[];
  developmentHourlyRate?: number;
  result: PricingResult;
  includeTravelCosts?: boolean;
  extraTravelVisits?: number;
  travelPostcodePrefix?: string;
  travelRegion?: number | null;
  travelDescription?: string;
  travelCostPerDay?: number;
  travelCostTotal?: number;
  implementationDays?: number;
  quoteLayout?: QuoteLayoutKey;
  assetsExpansion?: AssetExpansionSummary | null;
  expansionWorkItems?: ExpansionWorkItemConfig[];
  moduleWorkItems?: Array<Pick<ModuleConfig, "key" | "name" | "workItems">>;
};

function getTimeBasedGreeting(date = new Date()) {
  const hour = Number(new Intl.DateTimeFormat("nl-NL", {
    hour: "2-digit",
    hourCycle: "h23",
    timeZone: "Europe/Amsterdam",
  }).format(date));

  if (hour < 12) return "Goedemorgen";
  if (hour < 18) return "Goedemiddag";
  return "Goedenavond";
}

export function getGreeting(contactName?: string) {
  const greeting = getTimeBasedGreeting();
  if (!contactName?.trim()) return `${greeting},`;

  const firstName = contactName.trim().split(/\s+/)[0];
  return `${greeting} ${firstName},`;
}

export function getSelectedPaidModules(selectedModules: OfferModule[]) {
  return selectedModules.filter((module) => module.monthlyPrice > 0);
}

export function getFreeModules(selectedModules: OfferModule[]) {
  return selectedModules.filter((module) => module.monthlyPrice === 0);
}

const DEFAULT_NO_PACKAGE_SWITCH_KEYS = new Set(["mailchimp", "postnl", "suiteMkb", "powerbi", "leverschema"]);

function isPackageRelevantModule(module: OfferModule) {
  return module.monthlyPrice > 0 && !Boolean(module.noPackageSwitch ?? DEFAULT_NO_PACKAGE_SWITCH_KEYS.has(module.key));
}

function getModuleUnits(selectedModules: OfferModule[]) {
  return selectedModules.flatMap((module) => {
    const quantity = Math.max(0, Math.floor(Number(module.qty) || 0));
    return Array.from({ length: quantity }, () => ({
      ...module,
      qty: 1,
      total: module.monthlyPrice,
    }));
  });
}

function sortByHighestModulePrice(modules: OfferModule[]) {
  return [...modules].sort(
    (left, right) => right.monthlyPrice - left.monthlyPrice || left.name.localeCompare(right.name, "nl"),
  );
}

function groupModuleUnits(modules: OfferModule[]) {
  const grouped = new Map<string, OfferModule>();

  modules.forEach((module) => {
    const key = `${module.key}:${module.monthlyPrice}`;
    const current = grouped.get(key);

    if (current) {
      current.qty += 1;
      current.total = current.qty * current.monthlyPrice;
      return;
    }

    grouped.set(key, { ...module, qty: 1, total: module.monthlyPrice });
  });

  return Array.from(grouped.values());
}

function formatModuleList(modules: OfferModule[]) {
  return modules.map((module) => `${module.qty > 1 ? `${module.qty}x ` : ""}${module.name}`).join(", ");
}

export function getBillableModulesForPackage(selectedModules: OfferModule[], result: PricingResult) {
  const includedModules = Math.max(0, Math.floor(result.includedModules));
  const units = getModuleUnits(selectedModules);
  const packageRelevantUnits = sortByHighestModulePrice(units.filter(isPackageRelevantModule));
  const standaloneUnits = sortByHighestModulePrice(units.filter((module) => module.monthlyPrice > 0 && !isPackageRelevantModule(module)));

  return groupModuleUnits([
    ...packageRelevantUnits.slice(includedModules),
    ...standaloneUnits,
  ]);
}

export function getIncludedModulesForPackage(selectedModules: OfferModule[], result: PricingResult) {
  const includedModules = Math.max(0, Math.floor(result.includedModules));
  const packageRelevantUnits = sortByHighestModulePrice(getModuleUnits(selectedModules).filter(isPackageRelevantModule));

  return groupModuleUnits(packageRelevantUnits.slice(0, includedModules));
}

export function getModuleSummaryText(selectedModules: OfferModule[], result: PricingResult) {
  const included = getIncludedModulesForPackage(selectedModules, result);
  const billable = getBillableModulesForPackage(selectedModules, result);
  const free = getFreeModules(selectedModules);

  const lines: string[] = [];

  if (included.length > 0) {
    lines.push(`Inbegrepen betaalde modules: ${formatModuleList(included)}.`);
  }

  if (billable.length > 0) {
    lines.push(`Extra betaalde modules: ${formatModuleList(billable)}.`);
  }

  if (free.length > 0) {
    lines.push(`Gratis modules: ${free.map((module) => module.name).join(", ")}.`);
  }

  return lines.length > 0 ? lines : ["Er zijn geen losse modules geselecteerd."];
}

export function getLicenseRows(input: OfferTemplateInput) {
  const totalExtraUsers = Math.max(0, Math.floor(input.totalUsers - 1));
  const chauffeurExtraUsers = Math.min(
    totalExtraUsers,
    Math.max(0, Math.floor(input.chauffeurExtraUsers ?? 0)),
  );
  const regularExtraUsers = input.extraUsers === undefined
    ? totalExtraUsers - chauffeurExtraUsers
    : Math.min(
        totalExtraUsers - chauffeurExtraUsers,
        Math.max(0, Math.floor(input.extraUsers)),
      );
  const unassignedExtraUsers = Math.max(0, totalExtraUsers - regularExtraUsers - chauffeurExtraUsers);
  const displayedRegularExtraUsers = regularExtraUsers + unassignedExtraUsers;
  const planningAppUsers = Math.max(0, Math.floor(input.planningAppUsers ?? 0));
  const planningAppUserMonthly = Math.max(0, Number(input.planningAppUserMonthly) || 0);

  return [
    {
      amount: "1x",
      description: `Smart Trade ${input.result.name} 1ste gebruiker`,
      price: input.result.licenseFirst,
      total: input.result.licenseFirst,
    },
    ...(displayedRegularExtraUsers > 0
      ? [
          {
            amount: `${displayedRegularExtraUsers}x`,
            description: `Smart Trade ${input.result.name} Extra gebruiker`,
            price: input.result.licenseExtra,
            total: input.result.licenseExtra * displayedRegularExtraUsers,
          },
        ]
      : []),
    ...(chauffeurExtraUsers > 0
      ? [
          {
            amount: `${chauffeurExtraUsers}x`,
            description: "Licentie extra gebruiker (chauffeursmodule)",
            price: input.result.licenseExtra,
            total: input.result.licenseExtra * chauffeurExtraUsers,
          },
        ]
      : []),
    ...(planningAppUsers > 0
      ? [
          {
            amount: `${planningAppUsers}x`,
            description: "Planningapp gebruiker",
            price: planningAppUserMonthly,
            total: planningAppUserMonthly * planningAppUsers,
          },
        ]
      : []),
  ];
}

export function getSupportRows(input: OfferTemplateInput) {
  const totalExtraUsers = Math.max(0, Math.floor(input.totalUsers - 1));
  const chauffeurExtraUsers = Math.min(
    totalExtraUsers,
    Math.max(0, Math.floor(input.chauffeurExtraUsers ?? 0)),
  );
  const regularExtraUsers = input.extraUsers === undefined
    ? totalExtraUsers - chauffeurExtraUsers
    : Math.min(
        totalExtraUsers - chauffeurExtraUsers,
        Math.max(0, Math.floor(input.extraUsers)),
      );
  const unassignedExtraUsers = Math.max(0, totalExtraUsers - regularExtraUsers - chauffeurExtraUsers);
  const displayedRegularExtraUsers = regularExtraUsers + unassignedExtraUsers;

  return [
    {
      amount: "1x",
      description: `Smart Trade ${input.result.name} Supportcontract 1ste gebruiker`,
      price: input.result.supportFirst,
      total: input.result.supportFirst,
    },
    ...(displayedRegularExtraUsers > 0
      ? [
          {
            amount: `${displayedRegularExtraUsers}x`,
            description: `Smart Trade ${input.result.name} Supportcontract Extra gebruiker`,
            price: input.result.supportExtra,
            total: input.result.supportExtra * displayedRegularExtraUsers,
          },
        ]
      : []),
    ...(chauffeurExtraUsers > 0
      ? [
          {
            amount: `${chauffeurExtraUsers}x`,
            description: "Supportcontract extra gebruiker (chauffeursmodule)",
            price: input.result.supportExtra,
            total: input.result.supportExtra * chauffeurExtraUsers,
          },
        ]
      : []),
  ];
}

export function getModuleRows(input: OfferTemplateInput) {
  const billableModules = getBillableModulesForPackage(input.selectedModules, input.result);

  return billableModules.map((module) => ({
    amount: `${module.qty}x`,
    description: `${module.name}`,
    price: module.monthlyPrice,
    total: module.total,
  }));
}

export function getImplementationText(input: OfferTemplateInput) {
  const travelText = input.includeTravelCosts && input.travelCostTotal && input.travelCostTotal > 0
    ? " inclusief reiskosten"
    : "";

  return `Implementatie Smart Trade ${input.result.name} – ${input.totalUsers} gebruikers – implementatieplan: ${euro.format(
    input.result.implementationAfterAdjustment,
  )}${travelText} exclusief btw`;
}

export function getOfferTextBlocks(input: OfferTemplateInput) {
  const developmentHourlyRate = Math.max(
    0,
    Number(input.developmentHourlyRate) || DEFAULT_DEVELOPMENT_HOURLY_RATE,
  );

  return {
    greeting: getGreeting(input.contactName),
    intro: "Zoals besproken ontvangt u hierbij onze offerte voor de besproken onderdelen.",
    packageChoice: `Op basis van jullie wensen kwamen wij uit bij Smart Trade ${input.result.name}. In deze offerte ga ik uit van een compleet ERP systeem voor ${input.totalUsers} gelijktijdig ingelogde gebruikers.`,
    supportIntro:
      "Bij Troublefree hebben wij de licentieprijs van Smart Trade losgekoppeld van de prijs van support. U kunt zelf kiezen of u de support per uur betaalt of in een vast bedrag per maand, dit laatste noemen wij een supportcontract.",
    supportBullets: [
      "Gebruikers op weg helpen in de software",
      "Het beantwoorden van vragen over al in gebruik genomen functionaliteiten",
      "Kleine lay-out-aanpassingen",
    ],
    implementation:
      "Voor iedere implementatie maken wij gebruik van ons implementatieplan. Dit implementatieplan bestaat uit een vooraf vastgesteld aantal bezoeken om de meest voorkomende functies van Smart Trade in te stellen. In principe is het altijd mogelijk om binnen het vooraf vastgestelde aantal bezoeken het pakket op een goede manier in gebruik te nemen.",
    implementationOptions: [
      "Er worden wensen geschrapt zodat de implementatie wel past in het vooraf vastgestelde aantal bezoeken",
      `Er worden extra dagen bijgeboekt tegen een tarief van ${euro.format(IMPLEMENTATION_DAY_RATE)} per dag exclusief reiskosten`,
      `De implementatie en aankoop wordt geannuleerd, alleen de eerste dag wordt in rekening gebracht á ${euro.format(IMPLEMENTATION_DAY_RATE)} exclusief reiskosten`,
    ],
    finance:
      "Wij hebben een prima koppeling met diverse financiële pakketten. Een financieel pakket dien je zelf te betrekken en in te richten.",
    consultancy:
      `Aanvullend ontwikkelwerk en extra toekomstige consultancy zijn niet inbegrepen in het supportcontract. Wanneer er consultancy of ontwikkelwerkzaamheden nodig zijn, dan zullen wij jullie van tevoren vertellen dat hier kosten aan verbonden zijn. Het tarief voor consultancy werk is ${euro.format(developmentHourlyRate)} per uur.`,
    apiConnection:
      "Eventuele werkzaamheden ten behoeve van een API-koppeling maken geen onderdeel uit van de Smart Trade-implementatie. Indien gewenst, kunnen deze werkzaamheden door een ontwikkelaar worden uitgevoerd en worden de bestede uren afzonderlijk in rekening gebracht.",
    hardware:
      "De Troublefree consultant zal in overleg afstemmen wat voor hardware handig is en desgewenst hiervoor offertes bij zusterbedrijf PWA opvragen.",
    closing:
      "Deze offerte is onder voorbehoud van typefouten en/of calculatiefouten. De getoonde prijzen zijn exclusief 21% btw. Ook zijn onze algemene voorwaarden van toepassing.",
    contact:
      "Mochten er nog vragen zijn, dan kan je altijd contact met ons opnemen.",
  };
}
