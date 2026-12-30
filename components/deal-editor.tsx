"use client";
import DealAttachments from "@/components/deal-attachments";

import { createSaveQueue } from "@/lib/save-queue";

import { EXTRA_ADMINISTRATION_MONTHLY_PRICES, getExtraAdministrationLines, getExtraAdministrationQuoteRows } from "@/lib/extra-administrations";
import ExtraAdministrationsEditor from "@/components/extra-administrations-editor";


import { ImplementationOrderPreview, CreatedImplementationOrders } from "@/components/implementation-order-list";
import type { ImplementationModuleOrder } from "@/lib/implementation-order";
import type { CreatedModuleOrder } from "@/lib/implementation-order-batch";
import TicketEmployeeSelect from "@/components/ticket-employee-select";
import type { TicketEmployee } from "@/lib/implementation-ticket-creation";
import { getDealRelationId } from "@/lib/deal-relation";
import DealImplementationDetails from "@/components/deal-implementation-details";
import { getMiscellaneousOrderLines } from "@/lib/implementation-order";
import DealFulfillmentPanel from "@/components/deal-fulfillment-panel";
import type { DealFulfillmentStatus } from "@/lib/deal-fulfillment-queue";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Boxes,
  Calculator,
  CheckCircle2,
  ClipboardCheck,
  CloudUpload,
  Code2,
  Download,
  ExternalLink,
  FileText,
  LifeBuoy,
  LoaderCircle,
  Mail,
  MapPin,
  Package,
  RefreshCw,
  SlidersHorizontal,
  Users,
} from "lucide-react";
import { createQuotePdfFile, exportQuotePdf } from "@/lib/pdf";
import { getAssetExpansionTotals } from "@/lib/asset-expansions";
import { exportCustomerIntakePdf } from "@/lib/customer-intake-pdf";
import { splitCustomerContactName, type CustomerIntakeSummary } from "@/lib/customer-intake";
import type { DealApprovalStatus, DealApprovalSummary } from "@/lib/deal-approval";
import { getDealWithFallback, updateDealWithFallback } from "@/lib/deal-storage";
import {
  normalizeImplementationProgress,
  type ImplementationProgressKey,
  type ImplementationRecord,
} from "@/lib/implementations";
import { isProtectedAdminEmail } from "@/lib/protected-admin";
import {
  calculatePricing,
  euro,
  getEffectiveModuleConfig,
  getMinimumPackageForPaidModules,
  getPaidSelectedModuleCount,
  getRequiredModuleQuantities,
  isDigitalSignatureIncludedForChauffeurUsers,
  MODULES,
  type ModuleConfig,
} from "@/lib/pricing";
import { getTravelCostQuoteForPostcode, normalizePostcodePrefix, type SmartConnectPriceTier } from "@/lib/price-config";
import { QUOTE_LAYOUTS, normalizeQuoteLayout, getInitialQuoteLayout, isAssetQuoteLayout, type QuoteLayoutKey } from "@/lib/quote-layouts";
import {
  type AssetExpansionLine,
  type AssetExpansionSummary,
  type DealCalculatorInputs,
  type DealRecord,
  type ProfileRecord,
  canViewAllDeals,
  getProfileDisplayName,
  getSupabaseClient,
  getUserDisplayName,
} from "@/lib/supabase";
import { NumberStepper } from "@/components/number-stepper";
import DevelopmentLinesEditor from "@/components/development-lines-editor";
import ExtraUserOffer from "@/components/extra-user-offer";
import PriceBreakdown from "@/components/price-breakdown";
import { NumberInput, StatCard, StatusPill, TextArea, TextInput } from "@/components/ui";
import { useAuth } from "@/components/auth-provider";
import { usePricingConfig } from "@/components/pricing-provider";
import {
  getDevelopmentTotal,
  normalizeDevelopmentLines,
  type DevelopmentLine,
} from "@/lib/development-lines";

function toQuantities(dealModules: DealRecord["modules"] | undefined, modules: ModuleConfig[] = MODULES): Record<string, number> {
  const base = Object.fromEntries(modules.map((module) => [module.key, 0]));
  if (!Array.isArray(dealModules)) return base;
  for (const item of dealModules as Array<{ key?: string; qty?: number }>) {
    const moduleKey = item?.key === "planningsapp" ? "hoveniersapp" : item?.key;
    if (moduleKey && Object.prototype.hasOwnProperty.call(base, moduleKey)) {
      base[moduleKey] = Number(item.qty || 0);
    }
  }
  return base;
}

function normalizeInputs(
  deal: DealRecord,
  modules: ModuleConfig[],
  defaultDevelopmentHourlyRate: number,
): DealCalculatorInputs {
  const customerPortalOptionKeys = deal.calculator_inputs?.customerPortalOptionKeys;
  const chauffeurExtraUsers = Math.max(0, Number(deal.calculator_inputs?.chauffeurExtraUsers ?? 0));

  return {
    extraUsers: Math.max(0, Number(deal.calculator_inputs?.extraUsers ?? Number(deal.total_users || 1) - 1)),
    chauffeurExtraUsers,
    planningAppUsers: Math.max(0, Number(deal.calculator_inputs?.planningAppUsers ?? 0)),
    selectedPackage: String(deal.calculator_inputs?.selectedPackage || deal.package_key || "enterprise"),
    manualImplementationAdjustment: Number(deal.calculator_inputs?.manualImplementationAdjustment ?? deal.manual_implementation_adjustment ?? 0),
    includeVat: Boolean(deal.calculator_inputs?.includeVat ?? deal.include_vat ?? false),
    includeSupport: deal.calculator_inputs?.includeSupport ?? true,
    includeTravelCosts: deal.calculator_inputs?.includeTravelCosts ?? true,
    extraTravelVisits: deal.calculator_inputs?.extraTravelVisits ?? 0,
    travelPostcodePrefix: normalizePostcodePrefix(deal.calculator_inputs?.travelPostcodePrefix ?? ""),
    customerPortalOptionKeys: Array.isArray(customerPortalOptionKeys)
      ? customerPortalOptionKeys.filter((key): key is string => typeof key === "string")
      : [],
    extraAdministrationNames: Array.isArray(deal.calculator_inputs?.extraAdministrationNames) ? deal.calculator_inputs.extraAdministrationNames.map((name) => typeof name === "string" ? name : "") : [],
    extraAdministrations: Math.min(1000, Math.max(0, Math.floor(Number(deal.calculator_inputs?.extraAdministrations) || 0))),
    smartConnectConnections: Math.max(0, Number(deal.calculator_inputs?.smartConnectConnections ?? 0)),
    developmentLines: normalizeDevelopmentLines(deal.calculator_inputs?.developmentLines),
    developmentHourlyRate: Math.max(
      0,
      Number(deal.calculator_inputs?.developmentHourlyRate) || defaultDevelopmentHourlyRate,
    ),
    quantities: getRequiredModuleQuantities(
      deal.calculator_inputs?.quantities ?? toQuantities(deal.modules, modules),
      chauffeurExtraUsers,
    ),
    quoteLayout: getInitialQuoteLayout(deal.calculator_inputs?.quoteLayout, deal.calculator_inputs?.assetsExpansion?.lines, deal.calculator_inputs?.quoteLayoutManuallySelected),
    quoteLayoutManuallySelected: deal.calculator_inputs?.quoteLayoutManuallySelected ?? false,
    assetsExpansion: deal.calculator_inputs?.assetsExpansion ?? null,
  };
}

function formatExpansionAmount(line: AssetExpansionLine) {
  const suffix = line.cadence === "monthly" ? " p/m" : line.cadence === "annual" ? " p/j" : "";
  return `${euro.format(line.amount)}${suffix}`;
}

function getExpansionCadenceLabel(line: AssetExpansionLine) {
  if (line.cadence === "monthly") return "Per maand";
  if (line.cadence === "annual") return "Per jaar";
  return "Eenmalig";
}

function formatConnectionCount(count: number) {
  return count === 1 ? "1 connectie" : `${count} connecties`;
}

function formatDays(days: number) {
  const roundedDays = Math.round(days * 100) / 100;
  const label = roundedDays === 1 ? "dag" : "dagen";
  return `${new Intl.NumberFormat("nl-NL", { maximumFractionDigits: 2 }).format(roundedDays)} ${label}`;
}

function formatApprovalDate(value: string | null) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("nl-NL", {
    dateStyle: "long",
    timeStyle: "short",
  }).format(date);
}

type DealAssetOverview = {
  packageSwitch?: { from: string; to: string; endDate: string; sourceCount: number; completed: boolean } | null;
  licenseSync?: {status: string; quantity: number; administration?: string; previous?: number; target?: number; message?: string} | null;
  ready: boolean;
  prerequisiteErrors: string[];
  warnings: string[];
  total: number;
  createdCount: number;
  pendingCount: number;
  missingCount: number;
  relationId: number | null;
  administrationName: string | null;
  plannedGoLiveDate: string | null;
  items: Array<{
    key: string;
    assetClassId: number;
    name: string;
    source: string;
    status: "missing" | "pending" | "created";
    smartTradeAssetId: number | null;
    createdAt: string | null;
  }>;
};

type ImplementationOrderResponse = {
  orders?: ImplementationModuleOrder[];
  createdOrders?: CreatedModuleOrder[];
  error?: string;
  orderId?: string | null;
  orderCreatedAt?: string | null;
  relationId?: number;
};

async function loadDealAssetOverview(dealId: string) {
  const response = await fetch(`/api/deals/${encodeURIComponent(dealId)}/assets`, {
    cache: "no-store",
  });
  const json = await response.json().catch(() => ({})) as {
    overview?: DealAssetOverview;
    error?: string;
  };

  return { response, json };
}

function getSmartConnectPricing(
  connectionCount: number,
  tiers: SmartConnectPriceTier[],
  extraConnectionPrice: number,
) {
  const safeConnectionCount = Math.max(0, Math.floor(connectionCount));

  if (safeConnectionCount === 0) {
    return {
      connectionCount: 0,
      baseTier: null,
      extraConnections: 0,
      extraMonthly: 0,
      monthlyTotal: 0,
    };
  }

  const baseTier = tiers.find((tier) => safeConnectionCount <= tier.connections)
    ?? tiers[tiers.length - 1];
  const extraConnections = Math.max(0, safeConnectionCount - tiers[tiers.length - 1].connections);
  const extraMonthly = extraConnections * extraConnectionPrice;

  return {
    connectionCount: safeConnectionCount,
    baseTier,
    extraConnections,
    extraMonthly,
    monthlyTotal: baseTier.monthlyPrice + extraMonthly,
  };
}

function showOutlookPopupStatus(
  outlookWindow: Window | null,
  title: string,
  message: string,
  tone: "loading" | "error" = "loading",
) {
  if (!outlookWindow || outlookWindow.closed) return;

  try {
    const document = outlookWindow.document;
    document.title = title;
    document.documentElement.lang = "nl";
    document.body.replaceChildren();
    Object.assign(document.body.style, {
      margin: "0",
      minHeight: "100vh",
      display: "grid",
      placeItems: "center",
      padding: "24px",
      boxSizing: "border-box",
      background: "#0b1425",
      color: "#eef4ff",
      fontFamily: "Calibri, Arial, sans-serif",
    });

    const panel = document.createElement("main");
    Object.assign(panel.style, {
      width: "min(100%, 520px)",
      padding: "28px",
      border: `1px solid ${tone === "error" ? "#7f3540" : "#274a7f"}`,
      borderRadius: "8px",
      background: "#131f34",
      boxSizing: "border-box",
    });

    const heading = document.createElement("h1");
    heading.textContent = title;
    Object.assign(heading.style, {
      margin: "0 0 12px",
      fontSize: "24px",
      lineHeight: "1.2",
    });

    const description = document.createElement("p");
    description.textContent = message;
    Object.assign(description.style, {
      margin: "0",
      color: tone === "error" ? "#fecaca" : "#b9c8df",
      fontSize: "16px",
      lineHeight: "1.5",
    });

    panel.append(heading, description);
    document.body.append(panel);
  } catch {
    // Het tabblad kan al naar Microsoft zijn genavigeerd.
  }
}

function navigateOutlookPopup(outlookWindow: Window | null, url: string) {
  if (!outlookWindow || outlookWindow.closed) return false;

  try {
    outlookWindow.location.replace(url);
    return true;
  } catch {
    return false;
  }
}

export default function DealEditor({ dealId, focusMode = false }: { dealId: string; focusMode?: boolean }) {
  const { user, profile, role } = useAuth();
  const { pricingConfig } = usePricingConfig();
  const modules = pricingConfig.modules;
  const packages = useMemo(
    () => pricingConfig.packages.filter((packageConfig) => packageConfig.key !== "lite"),
    [pricingConfig.packages],
  );
  const supabase = getSupabaseClient();
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState("");
  const [dealOwnerId, setDealOwnerId] = useState<string | null>(null);
  const [salesConsultants, setSalesConsultants] = useState<ProfileRecord[]>([]);
  const [salesConsultantsLoaded, setSalesConsultantsLoaded] = useState(false);
  const [salesConsultantBusy, setSalesConsultantBusy] = useState(false);
  const [archivedAt, setArchivedAt] = useState<string | null>(null);
  const [archiveBusy, setArchiveBusy] = useState(false);
  const [implementation, setImplementation] = useState<ImplementationRecord | null>(null);
  const [implementationBusy, setImplementationBusy] = useState(false);
  const [customerIntake, setCustomerIntake] = useState<CustomerIntakeSummary | null>(null);
  const [customerIntakeEmail, setCustomerIntakeEmail] = useState("");
  const [customerIntakeRelationId, setCustomerIntakeRelationId] = useState("");
  const [, setCustomerIntakeStatus] = useState("");
  const [customerIntakeBusy, setCustomerIntakeBusy] = useState(false);
  const [customerOutlookBusy, setCustomerOutlookBusy] = useState(false);
  const [newCustomerOutlookBusy, setNewCustomerOutlookBusy] = useState(false);
  const [implementationOrderBusy, setImplementationOrderBusy] = useState<"preview" | "create" | null>(null);
  const [implementationTicketBusy, setImplementationTicketBusy] = useState(false);
  const [implementationTicketMessage, setImplementationTicketMessage] = useState("");
  const [implementationTicketId, setImplementationTicketId] = useState("");
  const [ticketHours, setTicketHours] = useState<{ workedHours: number; workedDays: number; hoursPerDay: number } | null>(null);
  const [ticketHoursError, setTicketHoursError] = useState("");
  const [ticketHoursRefresh, setTicketHoursRefresh] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setTicketHours(null);
    setTicketHoursError("");
    if (!implementation?.id || !implementationTicketId) return () => controller.abort();
    void (async () => {
      try {
        const response = await fetch(`/api/implementations/${encodeURIComponent(implementation.id)}/ticket?include=workedHours`, { cache: "no-store", signal: controller.signal });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Gewerkte uren ophalen mislukt.");
        if (!controller.signal.aborted && data.ticketId === implementationTicketId) setTicketHours(data);
      } catch (error) {
        if (!controller.signal.aborted) setTicketHoursError(error instanceof Error ? error.message : "Gewerkte uren ophalen mislukt.");
      }
    })();
    return () => controller.abort();
  }, [implementation?.id, implementationTicketId, ticketHoursRefresh]);
  const [existingImplementationTicketId, setExistingImplementationTicketId] = useState("");
  const [implementationTicketLoaded, setImplementationTicketLoaded] = useState(false);
  const [ticketBillingOrders, setTicketBillingOrders] = useState<CreatedModuleOrder[]>([]);
  const [ticketBillingOrder, setTicketBillingOrder] = useState("");
  const [ticketEmployees, setTicketEmployees] = useState<TicketEmployee[]>([]);
  const [ticketEmployee, setTicketEmployee] = useState("");
  const [ticketEmployeeRequired, setTicketEmployeeRequired] = useState(true);
  const ticketEmployeeReady = !ticketEmployeeRequired || Boolean(ticketEmployee);
  const [implementationTicketPending, setImplementationTicketPending] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setImplementationTicketId("");
    setExistingImplementationTicketId("");
    setImplementationTicketMessage("");
    setImplementationTicketLoaded(false);
    setImplementationTicketPending(false);
    setTicketEmployees([]);
    setTicketEmployee("");
    if (!implementation?.id) return () => controller.abort();
    void (async () => {
      try {
        const response = await fetch(`/api/implementations/${encodeURIComponent(implementation.id)}/ticket`, { cache: "no-store", signal: controller.signal });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Ticket laden mislukt.");
        if (controller.signal.aborted) return;
        setTicketBillingOrders(data.orders ?? []);
        setTicketEmployees(data.employees ?? []);
        setTicketEmployeeRequired(data.employeeRequired !== false);
        setTicketBillingOrder(data.billingOrder ? String(data.billingOrder) : data.orders?.length === 1 ? data.orders[0].orderId : "");
        setImplementationTicketId(data.ticketId || "");
        setImplementationTicketPending(Boolean(data.pending));
        setImplementationTicketLoaded(true);
        if (data.pending) setImplementationTicketMessage("De uitkomst van een eerdere ticketaanmaak is nog onbekend. Controleer het ticket in Troublefree.");
      } catch (error) {
        if (!controller.signal.aborted) setImplementationTicketMessage(error instanceof Error ? error.message : "Ticket laden mislukt.");
      }
    })();
    return () => controller.abort();
  }, [implementation?.id, implementation?.smart_trade_order_id, implementation?.assigned_consultant_id]);
  const [createdImplementationOrders, setCreatedImplementationOrders] = useState<CreatedModuleOrder[]>([]);
  const [implementationOrdersPending, setImplementationOrdersPending] = useState(false);
  const [implementationOrderPreview, setImplementationOrderPreview] = useState<ImplementationOrderResponse | null>(null);
  const [implementationOrderMessage, setImplementationOrderMessage] = useState("");
  const [implementationOrderMessageTone, setImplementationOrderMessageTone] = useState<"info" | "success" | "error">("info");
  const [quoteOutlookBusy, setQuoteOutlookBusy] = useState(false);
  const [quoteOutlookLink, setQuoteOutlookLink] = useState("");
  const [approvalStatus, setApprovalStatus] = useState<DealApprovalStatus | null>(null);
  const [approvalRequestedAt, setApprovalRequestedAt] = useState<string | null>(null);
  const [approvalExpiresAt, setApprovalExpiresAt] = useState<string | null>(null);
  const [acceptedAt, setAcceptedAt] = useState<string | null>(null);
  const [acceptedByName, setAcceptedByName] = useState("");
  const isManualApproval = acceptedByName.startsWith("Handmatig akkoord vastgelegd door ");
  const [previousApproval, setPreviousApproval] = useState<DealApprovalSummary | null>(null);
  const [fulfillment, setFulfillment] = useState<DealFulfillmentStatus | null>(null);
  const [acceptedByEmail, setAcceptedByEmail] = useState("");
  const [manualApprovalBusy, setManualApprovalBusy] = useState(false);
  const [manualApprovalOpen, setManualApprovalOpen] = useState(false);
  const [manualApprovalError, setManualApprovalError] = useState("");
  const [isNewCustomerDeal, setIsNewCustomerDeal] = useState(false);
  const [assetOverview, setAssetOverview] = useState<DealAssetOverview | null>(null);
  const [assetCreationBusy, setAssetCreationBusy] = useState(false);
  const [assetCreationStatus, setAssetCreationStatus] = useState("");

  const [customerName, setCustomerName] = useState("");
  const [quoteTitle, setQuoteTitle] = useState("Prijsvoorstel Smart Trade");
  const [contactName, setContactName] = useState("");
  const [salesName, setSalesName] = useState("");
  const [notes, setNotes] = useState("");

  const [extraUsers, setExtraUsers] = useState(1);
  const [chauffeurExtraUsers, setChauffeurExtraUsers] = useState(0);
  const [planningAppUsers, setPlanningAppUsers] = useState(0);
  const [selectedPackage, setSelectedPackage] = useState("enterprise");
  const [manualImplementationAdjustment, setManualImplementationAdjustment] = useState(0);
  const includeVat = false;
  const [includeSupport, setIncludeSupport] = useState(true);
  const [includeTravelCosts, setIncludeTravelCosts] = useState(true);
  const [extraTravelVisits, setExtraTravelVisits] = useState(0);
  const [travelPostcodePrefix, setTravelPostcodePrefix] = useState("");
  const [selectedCustomerPortalOptionKeys, setSelectedCustomerPortalOptionKeys] = useState<string[]>([]);
  const saveQueue = useRef(createSaveQueue());
  const [extraAdministrations, setExtraAdministrations] = useState(0);
  const [extraAdministrationNames, setExtraAdministrationNames] = useState<string[]>([]);
  const [smartConnectConnections, setSmartConnectConnections] = useState(0);
  const [developmentLines, setDevelopmentLines] = useState<DevelopmentLine[]>([]);
  const [developmentHourlyRate, setDevelopmentHourlyRate] = useState(pricingConfig.developmentHourlyRate);
  const [quantities, setQuantities] = useState<Record<string, number>>(Object.fromEntries(modules.map((module) => [module.key, 0])));
  const [quoteLayout, setQuoteLayout] = useState<QuoteLayoutKey>("standard");
  const [quoteLayoutManuallySelected, setQuoteLayoutManuallySelected] = useState(false);
  const [assetsExpansion, setAssetsExpansion] = useState<AssetExpansionSummary | null>(null);

  const currentSalesName = useMemo(() => getUserDisplayName(user, profile), [profile, user]);
  const currentSalesEmail = useMemo(() => user?.email ?? profile?.email ?? "", [profile, user]);
  const currentSalesTitle = profile?.job_title ?? "";
  const currentSalesWorkdays = profile?.workdays ?? "";
  const currentSalesPhone = profile?.mobile_phone ?? "";
  const canManageImplementation = isProtectedAdminEmail(user?.email);
  const selectedSalesConsultant = useMemo(
    () => salesConsultants.find((consultant) => consultant.id === dealOwnerId) ?? null,
    [dealOwnerId, salesConsultants],
  );
  const selectedSalesName = getProfileDisplayName(selectedSalesConsultant) || salesName || currentSalesName || "";
  const selectedSalesEmail = selectedSalesConsultant?.email
    || (dealOwnerId === user?.id ? currentSalesEmail : "");
  const selectedSalesTitle = selectedSalesConsultant?.job_title
    || (dealOwnerId === user?.id ? currentSalesTitle : "");
  const selectedSalesWorkdays = selectedSalesConsultant?.workdays
    || (dealOwnerId === user?.id ? currentSalesWorkdays : "");
  const selectedSalesPhone = selectedSalesConsultant?.mobile_phone
    || (dealOwnerId === user?.id ? currentSalesPhone : "");

  useEffect(() => {
    if (!acceptedAt) setFulfillment(null);
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function loadFulfillment() {
      try {
        const response = await fetch(`/api/deal-approvals?dealId=${encodeURIComponent(dealId)}`, { cache: "no-store" });
        if (response.ok && active) {
          const result = await response.json() as { approval?: DealApprovalSummary | null; fulfillment?: DealFulfillmentStatus | null };
          if (!active) return;
          const approval = result.approval;
          if (approval?.status === "revoked") {
            setApprovalStatus("revoked");
            setPreviousApproval(approval);
          }
          setFulfillment(result.fulfillment ?? null);
          if (!result.fulfillment || ["done", "skipped", "stale"].includes(result.fulfillment.status)) return;
        }
      } catch {
        // The next status check can recover from a temporary connection failure.
      }
      if (active && acceptedAt) timer = setTimeout(loadFulfillment, 15_000);
    }
    if (user && !loading) void loadFulfillment();
    return () => { active = false; clearTimeout(timer); };
  }, [acceptedAt, dealId, loading, user]);

  useEffect(() => {
    async function loadSalesConsultants() {
      if (!user) return;

      try {
        const response = await fetch("/api/deals/consultants", { cache: "no-store" });
        const json = await response.json().catch(() => ({})) as {
          users?: ProfileRecord[];
          error?: string;
        };
        if (!response.ok) throw new Error(json.error || "Gebruikers laden mislukt.");
        setSalesConsultants(Array.isArray(json.users) ? json.users : []);
      } catch (error) {
        setStatus(error instanceof Error ? error.message : "Gebruikers laden mislukt.");
      } finally {
        setSalesConsultantsLoaded(true);
      }
    }

    void loadSalesConsultants();
  }, [user]);

  useEffect(() => {
    async function loadDeal() {
      if (!user) {
        setStatus("Je moet ingelogd zijn om deze deal te openen.");
        setLoading(false);
        return;
      }

      const result = await getDealWithFallback(supabase, dealId);
      if (result.error || !result.deal) {
        setStatus(`Deal laden mislukt: ${result.error ?? "Niet gevonden"}`);
        setLoading(false);
        return;
      }

      const deal = result.deal;
      const inputs = normalizeInputs(deal, modules, pricingConfig.developmentHourlyRate);
      const savedCustomerEmail = deal.customer_email?.trim().toLowerCase() || "";

      setDealOwnerId(deal.user_id || user.id);
      setArchivedAt(deal.archived_at ?? null);
      setApprovalStatus(deal.accepted_at ? "accepted" : deal.approval_requested_at ? "open" : null);
      setApprovalRequestedAt(deal.approval_requested_at ?? null);
      setApprovalExpiresAt(deal.approval_expires_at ?? null);
      setAcceptedAt(deal.accepted_at ?? null);
      setAcceptedByName(deal.accepted_by_name ?? "");
      setAcceptedByEmail(deal.accepted_by_email ?? "");
      setIsNewCustomerDeal(!isAssetQuoteLayout(inputs.quoteLayout) && !deal.smart_trade_relation_id);
      setCustomerName(deal.customer_name || "");
      setQuoteTitle(deal.quote_title || "Prijsvoorstel Smart Trade");
      setContactName(deal.contact_name || "");
      setCustomerIntakeRelationId(getDealRelationId(deal)
        ? String(getDealRelationId(deal))
        : "");
      setCustomerIntakeEmail(savedCustomerEmail);
      setSalesName(deal.user_id === user.id && currentSalesName ? currentSalesName : deal.sales_name || "");
      setNotes(deal.notes || "");
      setExtraUsers(inputs.extraUsers);
      setChauffeurExtraUsers(inputs.chauffeurExtraUsers ?? 0);
      setPlanningAppUsers(inputs.planningAppUsers ?? 0);
      setSelectedPackage(inputs.selectedPackage);
      setManualImplementationAdjustment(inputs.manualImplementationAdjustment);
      setIncludeSupport(inputs.includeSupport ?? true);
      setIncludeTravelCosts(inputs.includeTravelCosts ?? true);
      setExtraTravelVisits(inputs.extraTravelVisits ?? 0);
      setTravelPostcodePrefix(inputs.travelPostcodePrefix ?? "");
      setSelectedCustomerPortalOptionKeys(inputs.customerPortalOptionKeys ?? []);
      setSmartConnectConnections(inputs.smartConnectConnections ?? 0);
      setExtraAdministrations(inputs.extraAdministrations ?? 0);
      setExtraAdministrationNames(inputs.extraAdministrationNames ?? []);
      setDevelopmentLines(inputs.developmentLines ?? []);
      setDevelopmentHourlyRate(inputs.developmentHourlyRate ?? pricingConfig.developmentHourlyRate);
      setQuantities(inputs.quantities);
      setQuoteLayout(normalizeQuoteLayout(inputs.quoteLayout));
      setQuoteLayoutManuallySelected(inputs.quoteLayoutManuallySelected ?? false);
      setAssetsExpansion(inputs.assetsExpansion ?? null);
      setStatus(result.warning ?? "");

      if (!isAssetQuoteLayout(inputs.quoteLayout) && supabase) {
        const { data: implementationData } = await supabase
          .from("implementations")
          .select("*")
          .eq("deal_id", dealId)
          .maybeSingle();
        setImplementation((implementationData as ImplementationRecord | null) ?? null);
      } else {
        setImplementation(null);
      }

      if (!isAssetQuoteLayout(inputs.quoteLayout)) {
        try {
          const intakeResponse = await fetch(
            `/api/customer-intakes?dealId=${encodeURIComponent(dealId)}`,
            { cache: "no-store" },
          );
          const intakeJson = await intakeResponse.json().catch(() => ({})) as {
            intake?: CustomerIntakeSummary | null;
            error?: string;
          };

          if (intakeResponse.ok && intakeJson.intake) {
            setCustomerIntake(intakeJson.intake);
            setIsNewCustomerDeal(true);
            setCustomerIntakeEmail(savedCustomerEmail || intakeJson.intake.recipientEmail);
            setCustomerIntakeRelationId(intakeJson.intake.smartTradeRelationId
              ? String(intakeJson.intake.smartTradeRelationId)
              : "");
          } else if (!intakeResponse.ok) {
            setCustomerIntakeStatus(intakeJson.error || "Klantformulier laden mislukt.");
          }
        } catch {
          setCustomerIntakeStatus("Klantformulier laden mislukt.");
        }
      }

      try {
        const { response, json } = await loadDealAssetOverview(dealId);
        if (response.ok && json.overview) setAssetOverview(json.overview);
      } catch {
        // Keep the deal accessible when the asset overview is unavailable.
      }

      setLoading(false);
    }

    void loadDeal();
  }, [currentSalesName, dealId, modules, pricingConfig.developmentHourlyRate, supabase, user]);

  useEffect(() => {
    if (!user || loading) return;
    let cancelled = false;
    let busy = false;
    async function refreshApproval() {
      if (busy || document.visibilityState === "hidden") return;
      busy = true;
      try {
        const result = await getDealWithFallback(supabase, dealId);
        if (cancelled || result.error || !result.deal) return;
        const deal = result.deal;
        setApprovalStatus((current) => deal.accepted_at ? "accepted" : deal.approval_requested_at ? "open" : current === "revoked" ? current : null);
        setApprovalRequestedAt(deal.approval_requested_at ?? null);
        setApprovalExpiresAt(deal.approval_expires_at ?? null);
        setAcceptedAt(deal.accepted_at ?? null);
        setAcceptedByName(deal.accepted_by_name ?? "");
        setAcceptedByEmail(deal.accepted_by_email ?? "");
      } finally { busy = false; }
    }
    const refresh = () => { void refreshApproval().catch(() => undefined); };
    const timer = window.setInterval(refresh, 15000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [dealId, user, loading, supabase]);

  useEffect(() => {
    if (loading || typeof window === "undefined") return;

    const url = new URL(window.location.href);
    if (url.searchParams.get("outlook") !== "connected") return;

    setStatus("Outlook is verbonden. Klik nogmaals op 'Direct verzenden via Outlook' om de mail te verzenden.");
    url.searchParams.delete("outlook");
    window.history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`);
  }, [loading]);

  const smartTradeExtraUsers = extraUsers + chauffeurExtraUsers;
  const totalUsers = smartTradeExtraUsers + 1;
  const results = useMemo(
    () => calculatePricing({
      extraUsers: smartTradeExtraUsers,
      chauffeurUsers: chauffeurExtraUsers,
      manualImplementationAdjustment,
      includeVat: false,
      quantities,
    }, pricingConfig),
    [chauffeurExtraUsers, manualImplementationAdjustment, pricingConfig, quantities, smartTradeExtraUsers],
  );
  const effectiveQuantities = useMemo(
    () => getRequiredModuleQuantities(quantities, chauffeurExtraUsers),
    [chauffeurExtraUsers, quantities],
  );
  const paidModuleCount = getPaidSelectedModuleCount(quantities, modules, chauffeurExtraUsers);
  const minimumPackage = getMinimumPackageForPaidModules(paidModuleCount, packages);
  const selectedPackageIndex = packages.findIndex((pkg) => pkg.key === selectedPackage);
  const minimumPackageIndex = packages.findIndex((pkg) => pkg.key === minimumPackage.key);
  const activePackage = packages[Math.max(selectedPackageIndex, minimumPackageIndex, 0)] ?? minimumPackage;
  const activeResult = results.find((pkg) => pkg.key === activePackage.key) ?? results[0];
  const isAssetsExpansionDeal = isAssetQuoteLayout(quoteLayout) && Boolean(assetsExpansion?.lines?.length);
  const quotedUserCount = isAssetsExpansionDeal ? smartTradeExtraUsers : totalUsers;
  const expansionTotals = useMemo(() => getAssetExpansionTotals(assetsExpansion?.lines ?? []), [assetsExpansion]);
  const expansionPriceComparison = useMemo(() => {
    if (quoteLayout === "miscellaneous") return null;
    const comparison = assetsExpansion?.priceComparison;
    if (!comparison) return null;

    return {
      currentMonthly: Number(comparison.currentMonthly) || 0,
      newMonthly: Number(comparison.newMonthly) || 0,
      currentAnnual: Number(comparison.currentAnnual) || 0,
      newAnnual: Number(comparison.newAnnual) || 0,
      source: comparison.source,
      currentPackageMonthly: Number(comparison.currentPackageMonthly) || 0,
      currentCustomerPortalMonthly: Number(comparison.currentCustomerPortalMonthly) || 0,
      currentSmartConnectMonthly: Number(comparison.currentSmartConnectMonthly) || 0,
    };
  }, [assetsExpansion, quoteLayout]);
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
  const supportMonthly = includeSupport ? activeResult.supportMonthly : 0;
  const planningAppMonthlyTotal = planningAppUsers * pricingConfig.planningAppUserMonthly;
  const licenseWithModulesMonthly = activeResult.licenseMonthly + activeResult.moduleMonthly + planningAppMonthlyTotal;
  const customerPortalMonthlyTotal = selectedCustomerPortalOptions.reduce((sum, option) => sum + option.monthlyPrice, 0);
  const administrationLines = useMemo(() => getExtraAdministrationLines(
    activePackage, extraAdministrations, EXTRA_ADMINISTRATION_MONTHLY_PRICES[activePackage.key], includeSupport,
  ), [activePackage, extraAdministrations, includeSupport]);
  const extraAdministrationsMonthly = administrationLines.reduce((sum, line) => sum + line.amount, 0);
  const expansionMonthlyTotal = customerPortalMonthlyTotal + smartConnectPricing.monthlyTotal + extraAdministrationsMonthly;
  const monthlyTotal = Math.max(
    0,
    activeResult.monthlyAfterDiscount
      - activeResult.supportMonthly
      + supportMonthly
      + expansionMonthlyTotal
      + planningAppMonthlyTotal,
  );
  const implementationBaseTotal = isAssetsExpansionDeal ? expansionTotals.once : activeResult.implementationAfterAdjustment;
  const implementationDays = pricingConfig.implementationDayRate > 0
    ? Math.max(0, implementationBaseTotal / pricingConfig.implementationDayRate)
    : 0;
  const assetTravelImplementationTotal = modules
    .map((module) => getEffectiveModuleConfig(module, effectiveQuantities, chauffeurExtraUsers))
    .filter((module) => (effectiveQuantities[module.key] ?? 0) > 0 && module.requiresTravel !== false)
    .reduce(
      (sum, module) => sum + (module.setupCost ?? 0) * Math.max(0, effectiveQuantities[module.key] ?? 0),
      0,
    );
  const travelImplementationBaseTotal = isAssetsExpansionDeal
    ? assetTravelImplementationTotal
    : activeResult.travelEligibleImplementationAfterAdjustment;
  const travelImplementationDays = pricingConfig.implementationDayRate > 0
    ? Math.max(0, travelImplementationBaseTotal / pricingConfig.implementationDayRate)
    : 0;
  const canCalculateTravelCosts = travelImplementationDays > 0;
  const effectiveIncludeTravelCosts = includeTravelCosts && canCalculateTravelCosts;
  const travelCostQuote = useMemo(
    () => getTravelCostQuoteForPostcode(pricingConfig, travelPostcodePrefix),
    [pricingConfig, travelPostcodePrefix],
  );
  const travelCostTotal = effectiveIncludeTravelCosts && travelCostQuote
    ? travelImplementationDays * travelCostQuote.pricePerDay
    : 0;
  const implementationTotal = implementationBaseTotal + travelCostTotal;
  const developmentTotal = getDevelopmentTotal(developmentLines, developmentHourlyRate);
  const oneTimeTotal = implementationTotal + developmentTotal;
  const adjustedResult = useMemo(() => ({
    ...activeResult,
    supportFirst: includeSupport ? activeResult.supportFirst : 0,
    supportExtra: includeSupport ? activeResult.supportExtra : 0,
    supportMonthly,
    monthlyBase: monthlyTotal,
    monthlyAfterDiscount: monthlyTotal,
    recurringTotalContract: monthlyTotal,
    implementationAfterAdjustment: implementationTotal,
    contractValue: monthlyTotal * 12 + oneTimeTotal,
    annualRecurring: monthlyTotal * 12,
    monthlyInclVat: monthlyTotal * activeResult.vatMultiplier,
    implementationInclVat: implementationTotal * activeResult.vatMultiplier,
    contractValueInclVat: (monthlyTotal * 12 + oneTimeTotal) * activeResult.vatMultiplier,
  }), [activeResult, implementationTotal, includeSupport, monthlyTotal, oneTimeTotal, supportMonthly]);
  const extraMonthlyRows = useMemo(() => {
    const rows = selectedCustomerPortalOptions.map((option) => ({
      amount: "1x",
      description: `Smart Trade - ${option.name}`,
      price: option.monthlyPrice,
      total: option.monthlyPrice,
    }));

    if (smartConnectPricing.baseTier) {
      rows.push({
        amount: "1x",
        description: `Smart Connect - ${formatConnectionCount(smartConnectPricing.baseTier.connections)}`,
        price: smartConnectPricing.baseTier.monthlyPrice,
        total: smartConnectPricing.baseTier.monthlyPrice,
      });
    }

    if (smartConnectPricing.extraConnections > 0) {
      rows.push({
        amount: `${smartConnectPricing.extraConnections}x`,
        description: "Smart Connect extra connectie",
        price: pricingConfig.smartConnectExtraConnectionPrice,
        total: smartConnectPricing.extraMonthly,
      });
    }

    rows.push(...getExtraAdministrationQuoteRows(administrationLines, extraAdministrationNames));
    return rows;
  }, [administrationLines, extraAdministrationNames, pricingConfig.smartConnectExtraConnectionPrice, selectedCustomerPortalOptions, smartConnectPricing]);
  const selectedModuleRows = modules
    .filter((module) => (effectiveQuantities[module.key] ?? 0) > 0)
    .map((module) => {
      const effectiveModule = getEffectiveModuleConfig(module, effectiveQuantities, chauffeurExtraUsers);
      const quantity = effectiveQuantities[module.key] ?? 0;

      return {
        ...effectiveModule,
        qty: quantity,
        total: effectiveModule.monthlyPrice * quantity,
      };
    });

  function setModuleChecked(moduleKey: string, checked: boolean) {
    setQuantities((currentQuantities) => {
      if (moduleKey === "digitaleOndertekening" && !checked && chauffeurExtraUsers > 0) {
        return currentQuantities;
      }

      return { ...currentQuantities, [moduleKey]: checked ? 1 : 0 };
    });
  }

  function toggleCustomerPortalOption(optionKey: string, checked: boolean) {
    setSelectedCustomerPortalOptionKeys((currentKeys) => {
      if (checked) {
        return currentKeys.includes(optionKey) ? currentKeys : [...currentKeys, optionKey];
      }

      return currentKeys.filter((key) => key !== optionKey);
    });
  }

  async function handleSalesConsultantChange(consultantId: string) {
    if (!user || salesConsultantBusy || consultantId === dealOwnerId) return;

    const consultant = salesConsultants.find((option) => option.id === consultantId);
    if (!consultant) {
      setStatus("De gekozen gebruiker is niet gevonden.");
      return;
    }

    const consultantName = getProfileDisplayName(consultant) || consultant.email || "Onbekende gebruiker";
    setSalesConsultantBusy(true);
    setStatus(`Deal wordt gekoppeld aan ${consultantName}...`);

    const result = await updateDealWithFallback(supabase, dealId, {
      user_id: consultant.id,
      sales_name: consultantName,
    });

    if (result.error) {
      setStatus(`Consultant wijzigen mislukt: ${result.error}`);
    } else {
      setDealOwnerId(result.deal?.user_id || consultant.id);
      setSalesName(result.deal?.sales_name || consultantName);
      setStatus(`Deal is gekoppeld aan ${consultantName}.`);
    }

    setSalesConsultantBusy(false);
  }

  async function handleArchiveToggle() {
    if (!user || archiveBusy) return;

    const isArchived = Boolean(archivedAt);
    if (!isArchived) {
      const confirmed = window.confirm(
        `Is de deal van ${customerName || quoteTitle || "deze klant"} klaar en mag deze naar het archief?`,
      );
      if (!confirmed) return;
    }

    const nextArchivedAt = isArchived ? null : new Date().toISOString();
    setArchiveBusy(true);
    setStatus(isArchived ? "Deal wordt teruggezet..." : "Deal wordt gearchiveerd...");

    try {
      const result = await updateDealWithFallback(supabase, dealId, {
        archived_at: nextArchivedAt,
      });
      if (result.error) {
        setStatus(`${isArchived ? "Terugzetten" : "Archiveren"} mislukt: ${result.error}`);
        return;
      }

      setArchivedAt(result.deal?.archived_at ?? nextArchivedAt);
      setStatus(
        result.warning
          ?? (isArchived
            ? "Deal is teruggezet naar actieve deals."
            : "Deal is klaar en staat nu in het archief."),
      );
    } finally {
      setArchiveBusy(false);
    }
  }

  async function handleManualApproval(suppliedReason: string) {
    if (!canEditDeal || manualApprovalBusy || acceptedAt) return;
    const reason = suppliedReason.trim();
    if (!reason || reason.length > 4000) {
      setManualApprovalError("Vul een reden in van maximaal 4000 tekens.");
      return;
    }
    setManualApprovalError("");
    setManualApprovalBusy(true);
    try {
      const response = await fetch(`/api/deals/${dealId}/telephone-approval`, {
        method: "POST", headers: {"Content-Type":"application/json"}, body: JSON.stringify({confirmed:true,reason,action:"manual"}),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Akkoord opslaan mislukt.");
      setAcceptedAt(result.deal.accepted_at);
      setAcceptedByName(result.deal.accepted_by_name || "");
      setAcceptedByEmail(result.deal.accepted_by_email || "");
      setApprovalStatus("accepted");
      setPreviousApproval(null);
      setManualApprovalOpen(false);
      setStatus("Handmatig akkoord is vastgelegd. De automatische verwerking is ingepland.");
      void refreshDealAssets(true);
    } catch (error) { setManualApprovalError(error instanceof Error ? error.message : "Akkoord opslaan mislukt."); }
    finally { setManualApprovalBusy(false); }
  }

  async function handleManualCustomerApproval(checked: boolean) {
    if (!checked || !user || manualApprovalBusy || acceptedAt || !isNewCustomerDeal) return;

    const recordedAt = new Date().toISOString();
    const recordedBy = currentSalesName || user.email || "Smart Trade";
    setManualApprovalBusy(true);
    setStatus("Klantakkoord wordt vastgelegd...");

    try {
      const result = await updateDealWithFallback(supabase, dealId, {
        accepted_at: recordedAt,
        accepted_by_name: `Handmatig vastgelegd door ${recordedBy}`,
        accepted_by_email: user.email ?? null,
      });
      if (result.error) {
        setStatus(`Klantakkoord vastleggen mislukt: ${result.error}`);
        return;
      }

      setAcceptedAt(result.deal?.accepted_at ?? recordedAt);
      setAcceptedByName(result.deal?.accepted_by_name ?? `Handmatig vastgelegd door ${recordedBy}`);
      setAcceptedByEmail(result.deal?.accepted_by_email ?? user.email ?? "");
      setApprovalStatus("accepted");
      setStatus("Klantakkoord is handmatig vastgelegd. Het Klantformulier is nu beschikbaar.");
    } finally {
      setManualApprovalBusy(false);
    }
  }

  async function handleStartImplementation() {
    if (!user || !supabase || implementationBusy || isAssetsExpansionDeal || implementation) return;

    setImplementationBusy(true);

    try {
      const current = await getDealWithFallback(supabase, dealId);
      if (!current.deal || current.error) {
        setStatus(`Deal laden mislukt: ${current.error ?? "Niet gevonden"}`);
        return;
      }
      const approvedDeal = current.deal.accepted_at ? current.deal : null;
      const customer = approvedDeal?.customer_name || customerName.trim() || quoteTitle.trim() || "deze klant";
      const confirmed = window.confirm(approvedDeal
        ? `Is ${customer} een nieuwe klant? De opgeslagen offerte wordt gebruikt voor de implementatie en de deal gaat naar het archief.`
        : `Is ${customer} een nieuwe klant? De deal wordt opgeslagen, naar het archief verplaatst en als implementatie klaargezet.`);
      if (!confirmed) return;

      setStatus("De implementatie wordt aangemaakt...");
      if (!approvedDeal && !(await handleSave())) return;

      const implementationDetails = approvedDeal ? {
        customer_name: approvedDeal.customer_name || approvedDeal.quote_title || "Nieuwe Smart Trade-klant",
        contact_name: approvedDeal.contact_name,
        quote_title: approvedDeal.quote_title,
        package_name: approvedDeal.package_name,
        implementation_total: approvedDeal.implementation_total,
        sales_name: approvedDeal.sales_name,
      } : {
        customer_name: customerName.trim() || quoteTitle.trim() || "Nieuwe Smart Trade-klant",
        contact_name: contactName.trim() || null,
        quote_title: quoteTitle.trim() || null,
        package_name: activeResult.name,
        implementation_total: implementationTotal,
        sales_name: salesName.trim() || currentSalesName || null,
      };

      const { data, error } = await supabase
        .from("implementations")
        .insert({
          deal_id: dealId,
          ...implementationDetails,
          status: "new",
          notes: null,
        } as never)
        .select("*")
        .single();

      if (error) {
        const { data: existingImplementation } = await supabase
          .from("implementations")
          .select("*")
          .eq("deal_id", dealId)
          .maybeSingle();

        if (!existingImplementation) {
          setStatus(`Implementatie aanmaken mislukt: ${error.message}`);
          return;
        }

        setImplementation(existingImplementation as ImplementationRecord);
      } else {
        setImplementation(data as ImplementationRecord);
      }

      const nextArchivedAt = archivedAt ?? new Date().toISOString();
      const archiveResult = await updateDealWithFallback(supabase, dealId, {
        archived_at: nextArchivedAt,
      });

      if (archiveResult.error) {
        setStatus(`Implementatie is aangemaakt, maar de deal kon niet worden gearchiveerd: ${archiveResult.error}`);
        return;
      }

      setArchivedAt(archiveResult.deal?.archived_at ?? nextArchivedAt);
      setStatus("Nieuwe klant is als implementatie aangemaakt en staat klaar om toe te wijzen.");
      await refreshDealAssets(true);
    } finally {
      setImplementationBusy(false);
    }
  }

  async function completeImplementationProgress(key: ImplementationProgressKey) {
    if (!implementation || !supabase || !canManageImplementation) return false;

    const currentProgress = normalizeImplementationProgress(implementation.progress);
    if (currentProgress[key]) return true;

    const { data, error } = await supabase
      .from("implementations")
      .update({ progress: { ...currentProgress, [key]: true } } as never)
      .eq("id", implementation.id)
      .select("*")
      .single();

    if (error) return false;
    setImplementation(data as ImplementationRecord);
    return true;
  }

  async function handleImplementationTicket(mode: "create" | "link" | "retry" | "unlink" = "create") {
    if (!implementation || !canManageImplementation || !implementationTicketLoaded || (implementationTicketPending && mode !== "retry") || implementationTicketBusy) return;
    if ((mode === "create" || mode === "retry") && (!ticketBillingOrder || !ticketEmployeeReady)) return;
    if (mode === "retry" && !window.confirm("Heb je in Troublefree gecontroleerd dat er geen implementatieticket is aangemaakt? Alleen dan kun je veilig opnieuw proberen.")) return;
    setImplementationTicketBusy(true);
    setImplementationTicketMessage("");
    try {
      const response = await fetch(`/api/implementations/${encodeURIComponent(implementation.id)}/ticket`, {
        method: mode === "unlink" ? "DELETE" : mode === "link" ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        ...(mode === "unlink" ? { body: JSON.stringify({ expectedTicketId: implementationTicketId }) } : mode === "link" ? { body: JSON.stringify({ ticketId: existingImplementationTicketId.trim(), ...(implementationTicketId ? { expectedTicketId: implementationTicketId } : {}) }) } : { body: JSON.stringify({ retryConfirmed: mode === "retry", billingOrder: ticketBillingOrder, employee: ticketEmployee }) }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Ticket verwerken mislukt.");
      setImplementationTicketId(data.ticketId || "");
      setImplementationTicketPending(false);
      setExistingImplementationTicketId("");
      setImplementationTicketMessage(mode === "unlink" ? "Ticket ontkoppeld. Het ticket blijft bestaan in Troublefree. Je kunt nu een nieuw ticket aanmaken." : `Implementatie ticket ${data.ticketId} ${mode === "link" ? "gekoppeld" : data.alreadyCreated ? "bestaat al" : "aangemaakt"}.`);
    } catch (error) {
      setImplementationTicketMessage(error instanceof Error ? error.message : "Ticket aanmaken mislukt.");
    } finally { setImplementationTicketBusy(false); }
  }

  async function handleNewCustomerOutlookDraft() {
    if (!implementation || !canManageImplementation || newCustomerOutlookBusy) return;

    const outlookWindow = window.open("about:blank", "_blank");
    if (outlookWindow) outlookWindow.opener = null;
    showOutlookPopupStatus(
      outlookWindow,
      "Nieuwe klantmail voorbereiden",
      "De e-mail met alle klant- en implementatiegegevens wordt verzonden.",
    );
    setNewCustomerOutlookBusy(true);
    setStatus("Outlook-verbinding wordt gecontroleerd...");

    const returnTo = `/deals/${encodeURIComponent(dealId)}`;

    try {
      const statusResponse = await fetch(
        `/api/outlook/status?returnTo=${encodeURIComponent(returnTo)}`,
        { cache: "no-store" },
      );
      const statusJson = await statusResponse.json().catch(() => ({})) as {
        connected?: boolean;
        connectUrl?: string;
        error?: string;
      };
      if (!statusResponse.ok) {
        throw new Error(statusJson.error || "Outlook-verbinding controleren mislukt.");
      }
      if (!statusJson.connected) {
        const connectUrl = statusJson.connectUrl || `/api/outlook/connect?returnTo=${encodeURIComponent(returnTo)}`;
        setStatus("Outlook wordt eenmalig verbonden...");
        if (!navigateOutlookPopup(outlookWindow, connectUrl)) window.location.assign(connectUrl);
        return;
      }

      setStatus("Nieuwe klantmail wordt verzonden...");
      const response = await fetch(
        `/api/implementations/${encodeURIComponent(implementation.id)}/new-customer-send?returnTo=${encodeURIComponent(returnTo)}`,
        { method: "POST" },
      );
      const json = await response.json().catch(() => ({})) as {
        webLink?: string;
        reconnectRequired?: boolean;
        connectUrl?: string;
        error?: string;
      };

      if (json.reconnectRequired && json.connectUrl) {
        setStatus("Outlook moet opnieuw worden verbonden...");
        if (!navigateOutlookPopup(outlookWindow, json.connectUrl)) window.location.assign(json.connectUrl);
        return;
      }
      if (!response.ok || !json.webLink) {
        throw new Error(json.error || "Nieuwe klantmail verzenden mislukt.");
      }

      const progressSaved = await completeImplementationProgress("newCustomerEmail");
      if (!navigateOutlookPopup(outlookWindow, json.webLink)) window.location.assign(json.webLink);
      setStatus(progressSaved
        ? "Nieuwe klantmail is via Outlook verzonden en afgevinkt bij de implementatie."
        : "Nieuwe klantmail is via Outlook verzonden, maar de voortgang kon niet worden afgevinkt.");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Nieuwe klantmail verzenden mislukt.";
      showOutlookPopupStatus(outlookWindow, "Nieuwe klantmail niet verzonden", message, "error");
      setStatus(message);
    } finally {
      setNewCustomerOutlookBusy(false);
    }
  }

  useEffect(() => {
    if (!implementation?.id || !canManageImplementation) return;
    const controller = new AbortController();
    void fetch(`/api/deals/${encodeURIComponent(dealId)}/order`, { signal: controller.signal })
      .then(async response => response.ok ? response.json() : null)
      .then(data => { if (data && !controller.signal.aborted) { setCreatedImplementationOrders(data.orders ?? []); setImplementationOrdersPending(Boolean(data.pending)); } })
      .catch(() => undefined);
    return () => controller.abort();
  }, [implementation?.id, canManageImplementation, dealId]);

  async function handleImplementationOrder(mode: "preview" | "create") {
    if (!implementation || !canManageImplementation || implementationOrderBusy) return;

    setImplementationOrderBusy(mode);
    setImplementationOrderMessageTone("info");
    setImplementationOrderMessage(
      mode === "preview" ? "Order wordt gecontroleerd..." : "Live order wordt aangemaakt...",
    );

    try {
      const response = await fetch(
        `/api/implementations/${encodeURIComponent(implementation.id)}/order`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ mode }),
        },
      );
      const json = await response.json().catch(() => ({})) as ImplementationOrderResponse;
      if (!response.ok) throw new Error(json.error || "Implementatieorder verwerken mislukt.");

      if (mode === "preview") {
        setImplementationOrderPreview(json);
        setImplementationOrderMessageTone("success");
        setImplementationOrderMessage(
          `Controle geslaagd voor relatie ${json.relationId}: ${json.orders?.length ?? 0} afzonderlijke verkooporders.`,
        );
        return;
      }

      setCreatedImplementationOrders(json.createdOrders ?? []);
      setImplementation((current) => current ? {
        ...current,
        smart_trade_order_id: json.orderId ?? "Aangemaakt",
        smart_trade_order_created_at: json.orderCreatedAt ?? new Date().toISOString(),
        smart_trade_order_pending_at: null,
        progress: {
          ...normalizeImplementationProgress(current.progress),
          implementationOrder: true,
        },
      } : current);
      setImplementationOrderPreview(null);
      setImplementationOrderMessageTone("success");
      setImplementationOrderMessage(
        `Smart Trade-verkooporders ${json.orderId || ""} aangemaakt. Implementatieorders staan op Verwerkt.`,
      );
    } catch (error) {
      setImplementationOrderPreview(null);
      if (mode === "create") {
        setImplementationOrdersPending(true);
        const status = await fetch(`/api/deals/${encodeURIComponent(dealId)}/order`)
          .then(response => response.ok ? response.json() : null).catch(() => null);
        if (status) setCreatedImplementationOrders(status.orders ?? []);
      }
      setImplementationOrderMessageTone("error");
      setImplementationOrderMessage(
        error instanceof Error ? error.message : "Implementatieorder verwerken mislukt.",
      );
    } finally {
      setImplementationOrderBusy(null);
    }
  }

  function applyDealApproval(approval: DealApprovalSummary | null) {
    setPreviousApproval(approval?.status === "revoked" ? approval : null);
    if (!approval) {
      setApprovalStatus(null);
      setApprovalRequestedAt(null);
      setApprovalExpiresAt(null);
      setAcceptedAt(null);
      setAcceptedByName("");
      setAcceptedByEmail("");
      return;
    }

    setApprovalStatus(approval.status);
    setApprovalRequestedAt(approval.status === "revoked" ? null : approval.draftedAt);
    setApprovalExpiresAt(approval.status === "revoked" ? null : approval.expiresAt);
    setAcceptedAt(approval.status === "accepted" ? approval.acceptedAt : null);
    setAcceptedByName(approval.status === "accepted" ? approval.acceptedByName : "");
    setAcceptedByEmail(approval.status === "accepted" ? approval.acceptedByEmail : "");
  }

  async function refreshDealApproval() {
    try {
      const response = await fetch(
        `/api/deal-approvals?dealId=${encodeURIComponent(dealId)}`,
        { cache: "no-store" },
      );
      const json = await response.json().catch(() => ({})) as {
        approval?: DealApprovalSummary | null;
      };
      if (response.ok) {
        applyDealApproval(json.approval ?? null);
        void refreshDealAssets(true);
      }
    } catch {
      // De deal blijft bruikbaar; de status wordt bij de volgende actie opnieuw geladen.
    }
  }

  async function refreshDealAssets(quiet = false) {
    try {
      const { response, json } = await loadDealAssetOverview(dealId);

      if (!response.ok || !json.overview) {
        if (!quiet) setAssetCreationStatus(json.error || "Assets voorbereiden mislukt.");
        return;
      }

      setAssetOverview(json.overview);
      if (!quiet) setAssetCreationStatus("");
    } catch {
      if (!quiet) setAssetCreationStatus("Assets voorbereiden mislukt.");
    }
  }

  async function handleCreateAssets() {
    if (assetCreationBusy) return;

    setAssetCreationBusy(true);
    setAssetCreationStatus("Assets worden aangemaakt in Smart Trade...");

    try {
      const response = await fetch(`/api/deals/${encodeURIComponent(dealId)}/assets`, {
        method: "POST",
      });
      const json = await response.json().catch(() => ({})) as {
        message?: string;
        overview?: DealAssetOverview;
        error?: string;
      };

      if (json.overview) setAssetOverview(json.overview);
      if (!response.ok) {
        setAssetCreationStatus(json.error || "Assets aanmaken mislukt.");
        return;
      }

      setAssetCreationStatus(json.message || "Assets zijn aangemaakt in Smart Trade.");
      await refreshDealAssets(true);
    } catch {
      setAssetCreationStatus("Assets aanmaken mislukt.");
    } finally {
      setAssetCreationBusy(false);
    }
  }

  function handleSave(): Promise<boolean> {
    return saveQueue.current(() => performSave()).catch((error) => {
      setStatus(error instanceof Error ? `Opslaan mislukt: ${error.message}` : "Opslaan mislukt.");
      return false;
    });
  }

  async function performSave(): Promise<boolean> {
    if (!user) {
      setStatus("Je moet ingelogd zijn om deze deal op te slaan.");
      return false;
    }
    const customerEmail = customerIntakeEmail.trim().toLowerCase();
    const payload = isAssetsExpansionDeal
      ? {
          user_id: dealOwnerId || user.id,
          customer_name: customerName || null,
          customer_email: customerEmail || null,
          quote_title: quoteTitle,
          contact_name: contactName || null,
          sales_name: salesName || currentSalesName || null,
          package_key: activeResult.key,
          package_name: "Uitbreiding",
          total_users: quotedUserCount,
          contract_months: 1,
          discount_pct: 0,
          include_vat: includeVat,
          manual_monthly_adjustment: 0,
          manual_implementation_adjustment: expansionTotals.once,
          monthly_base: expansionTotals.monthly,
          monthly_total: expansionTotals.monthly,
          implementation_total: implementationTotal,
          contract_value: expansionTotals.monthly + expansionTotals.annual + implementationTotal,
          annual_recurring: expansionTotals.monthly * 12 + expansionTotals.annual,
          modules: selectedModuleRows,
          notes,
          calculator_inputs: {
            implementationDayRate: pricingConfig.implementationDayRate,
            extraUsers,
            chauffeurExtraUsers,
            planningAppUsers,
            selectedPackage: activeResult.key,
            manualImplementationAdjustment: expansionTotals.once,
            includeVat,
            includeTravelCosts: effectiveIncludeTravelCosts,
            extraTravelVisits,
            travelPostcodePrefix,
            travelCostPerDay: travelCostQuote?.pricePerDay ?? 0,
            travelCostTotal,
            travelRegion: travelCostQuote?.postcodeRow?.region ?? null,
            developmentLines: normalizeDevelopmentLines(developmentLines),
            developmentHourlyRate,
            quantities: effectiveQuantities,
            quoteLayout,
            quoteLayoutManuallySelected,
            assetsExpansion,
          },
        }
      : {
      user_id: dealOwnerId || user.id,
      customer_name: customerName || null,
      customer_email: customerEmail || null,
      quote_title: quoteTitle,
      contact_name: contactName || null,
      sales_name: salesName || currentSalesName || null,
      package_key: activeResult.key,
      package_name: activeResult.name,
      total_users: totalUsers,
      contract_months: 1,
      discount_pct: 0,
      include_vat: includeVat,
      manual_monthly_adjustment: 0,
      manual_implementation_adjustment: manualImplementationAdjustment,
      monthly_base: monthlyTotal,
      monthly_total: monthlyTotal,
      implementation_total: implementationTotal,
      contract_value: monthlyTotal * 12 + oneTimeTotal,
      annual_recurring: monthlyTotal * 12,
      modules: selectedModuleRows,
      notes,
      calculator_inputs: {
        implementationDayRate: pricingConfig.implementationDayRate,
        implementationDays,
        extraUsers,
        chauffeurExtraUsers,
        planningAppUsers,
        selectedPackage: activeResult.key,
        manualImplementationAdjustment,
        includeVat,
        includeSupport,
        includeTravelCosts: effectiveIncludeTravelCosts,
        extraTravelVisits,
        travelPostcodePrefix,
        travelCostPerDay: travelCostQuote?.pricePerDay ?? 0,
        travelCostTotal,
        travelRegion: travelCostQuote?.postcodeRow?.region ?? null,
        customerPortalOptionKeys: selectedCustomerPortalOptionKeys,
        customerPortalOptions: selectedCustomerPortalOptions.map((option) => ({
          key: option.key,
          name: option.name,
          monthlyPrice: option.monthlyPrice,
        })),
        extraAdministrations,
        extraAdministrationNames: extraAdministrationNames.slice(0, extraAdministrations).map((name) => name.trim()),
        smartConnectConnections,
        smartConnectPricing,
        developmentLines: normalizeDevelopmentLines(developmentLines),
        developmentHourlyRate,
        quantities: effectiveQuantities,
        quoteLayout,
        quoteLayoutManuallySelected,
        assetsExpansion,
      },
    };

    const result = await updateDealWithFallback(supabase, dealId, payload);
    if (result.error) {
      setStatus(`Opslaan mislukt: ${result.error}`);
      return false;
    }
    const saveMessage = result.warning ?? "Deal opnieuw berekend en opgeslagen.";
    if (approvalStatus && approvalRequestedAt) await refreshDealApproval();
    await refreshDealAssets(true);
    setStatus(saveMessage);
    return true;
  }

  async function saveCustomerEmail() {
    if (!user) return false;

    const customerEmail = customerIntakeEmail.trim().toLowerCase();
    setCustomerIntakeEmail(customerEmail);
    const result = await updateDealWithFallback(supabase, dealId, {
      customer_email: customerEmail || null,
    });
    if (result.error) {
      setStatus(`E-mailadres klant opslaan mislukt: ${result.error}`);
      return false;
    }
    return true;
  }

  async function handlePdfExport() {
    setStatus("PDF wordt gemaakt...");

    try {
      await exportQuotePdf(getQuotePdfInput());
      setStatus("PDF is gemaakt.");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "PDF maken mislukt.");
    }
  }

  function getQuotePdfInput() {
    return {
      quoteTitle,
      customerName,
      contactName,
      salesName: selectedSalesName,
      salesEmail: selectedSalesEmail,
      salesPhone: selectedSalesPhone,
      salesTitle: selectedSalesTitle,
      salesWorkdays: selectedSalesWorkdays,
      notes,
      includeVat,
      totalUsers: quotedUserCount,
      extraUsers,
      chauffeurExtraUsers,
      planningAppUsers,
      planningAppUserMonthly: pricingConfig.planningAppUserMonthly,
      selectedModules: selectedModuleRows,
      extraMonthlyRows,
      developmentLines: normalizeDevelopmentLines(developmentLines),
      developmentHourlyRate,
      result: adjustedResult,
      includeTravelCosts: effectiveIncludeTravelCosts,
      extraTravelVisits,
      travelPostcodePrefix,
      travelRegion: travelCostQuote?.postcodeRow?.region ?? null,
      travelDescription: travelCostQuote?.postcodeRow?.description ?? "",
      travelCostPerDay: travelCostQuote?.pricePerDay ?? 0,
      travelCostTotal,
      implementationDays,
      quoteLayout,
      assetsExpansion,
      expansionWorkItems: pricingConfig.expansionWorkItems,
      moduleWorkItems: pricingConfig.modules,
    };
  }

  async function handleQuoteOutlookDraft() {
    const recipientEmail = customerIntakeEmail.trim().toLowerCase();
    if (!recipientEmail || !/^\S+@\S+\.\S+$/.test(recipientEmail)) {
      setStatus("Vul eerst een geldig e-mailadres van de klant in.");
      return;
    }
    if (quoteOutlookBusy) return;

    const returnTo = `/deals/${encodeURIComponent(dealId)}`;
    const outlookWindow = window.open("about:blank", "_blank");
    if (outlookWindow) outlookWindow.opener = null;
    showOutlookPopupStatus(
      outlookWindow,
      "E-mail voorbereiden",
      "De offerte-PDF wordt gemaakt en aan de e-mail toegevoegd.",
    );
    setQuoteOutlookLink("");
    setQuoteOutlookBusy(true);
    setStatus("Outlook-verbinding wordt gecontroleerd...");

    try {
      const statusResponse = await fetch(
        `/api/outlook/status?returnTo=${encodeURIComponent(returnTo)}`,
        { cache: "no-store" },
      );
      const statusJson = await statusResponse.json().catch(() => ({})) as {
        connected?: boolean;
        connectUrl?: string;
        error?: string;
      };
      if (!statusResponse.ok) {
        const message = statusJson.error || "Outlook-verbinding controleren mislukt.";
        showOutlookPopupStatus(outlookWindow, "E-mail niet verzonden", message, "error");
        throw new Error(message);
      }
      if (!statusJson.connected) {
        const connectUrl = statusJson.connectUrl || `/api/outlook/connect?returnTo=${encodeURIComponent(returnTo)}`;
        setStatus("Outlook wordt eenmalig verbonden...");
        if (!navigateOutlookPopup(outlookWindow, connectUrl)) {
          window.location.assign(connectUrl);
        }
        return;
      }

      setStatus("Deal wordt opgeslagen voor de akkoordlink...");
      const saved = await handleSave();
      if (!saved) throw new Error("De deal kon niet worden opgeslagen. De e-mail is niet gemaakt.");

      setStatus("Beveiligde akkoordlink wordt gemaakt...");
      const approvalResponse = await fetch("/api/deal-approvals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dealId,
          recipientEmail,
          contactName,
        }),
      });
      const approvalJson = await approvalResponse.json().catch(() => ({})) as {
        approval?: DealApprovalSummary;
        error?: string;
      };
      if (!approvalResponse.ok || !approvalJson.approval?.publicUrl) {
        throw new Error(approvalJson.error || "De beveiligde akkoordlink kon niet worden gemaakt.");
      }
      const approval = approvalJson.approval;
      applyDealApproval(approval);

      setStatus("Offerte-PDF en E-mail worden verzonden...");
      const attachment = await createQuotePdfFile(getQuotePdfInput());
      showOutlookPopupStatus(
        outlookWindow,
        "E-mail voorbereiden",
        "De offerte is gemaakt. Outlook voegt de PDF nu als bijlage toe.",
      );
      const formData = new FormData();
      formData.set("recipientEmail", recipientEmail);
      formData.set("customerName", customerName);
      formData.set("contactName", contactName);
      formData.set("approvalUrl", approval.publicUrl);
      formData.set("dealId", dealId);
      formData.set("attachment", attachment);

      const response = await fetch(
        `/api/outlook/send?returnTo=${encodeURIComponent(returnTo)}`,
        { method: "POST", body: formData },
      );
      const json = await response.json().catch(() => ({})) as {
        webLink?: string;
        reconnectRequired?: boolean;
        connectUrl?: string;
        error?: string;
      };

      if (json.reconnectRequired && json.connectUrl) {
        setStatus("Outlook moet opnieuw worden verbonden...");
        if (!navigateOutlookPopup(outlookWindow, json.connectUrl)) {
          window.location.assign(json.connectUrl);
        }
        return;
      }
      if (!response.ok || !json.webLink) {
        const message = json.error || "E-mail verzenden mislukt.";
        showOutlookPopupStatus(outlookWindow, "E-mail niet verzonden", message, "error");
        throw new Error(message);
      }

      let trackingWarning = "";
      try {
        const trackingResponse = await fetch("/api/deal-approvals", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ dealId, approvalId: approval.id }),
        });
        const trackingJson = await trackingResponse.json().catch(() => ({})) as {
          approval?: DealApprovalSummary;
          error?: string;
        };
        if (trackingResponse.ok && trackingJson.approval) {
          applyDealApproval(trackingJson.approval);
        } else {
          trackingWarning = trackingJson.error || "De akkoordstatus kon niet worden bijgewerkt.";
        }
      } catch {
        trackingWarning = "De akkoordstatus kon niet worden bijgewerkt.";
      }

      if (!navigateOutlookPopup(outlookWindow, json.webLink)) {
        window.location.assign(json.webLink);
      }
      setQuoteOutlookLink(json.webLink);
      setStatus(
        trackingWarning
          ? `E-mail is verzonden. ${trackingWarning}`
          : "E-mail met offerte-PDF en akkoordlink is verzonden.",
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : "E-mail verzenden mislukt.";
      showOutlookPopupStatus(outlookWindow, "E-mail niet verzonden", message, "error");
      setStatus(message);
    } finally {
      setQuoteOutlookBusy(false);
    }
  }

  async function saveCustomerIntake(regenerate = false) {
    if (customerIntakeBusy) return null;

    const relationIdText = customerIntakeRelationId.trim();
    const relationId = relationIdText ? Number(relationIdText) : null;
    if (relationId !== null && (!Number.isSafeInteger(relationId) || relationId <= 0)) {
      setCustomerIntakeStatus("Vul een geldig bestaand relatie-ID in.");
      return null;
    }

    setCustomerIntakeBusy(true);
    setCustomerIntakeStatus(regenerate ? "Nieuwe klantlink wordt gemaakt..." : "Klantlink wordt gemaakt...");

    try {
      const response = await fetch("/api/customer-intakes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dealId,
          recipientEmail: customerIntakeEmail,
          regenerate,
          smartTradeRelationId: relationId,
        }),
      });
      const json = await response.json().catch(() => ({})) as {
        intake?: CustomerIntakeSummary;
        error?: string;
      };

      if (!response.ok || !json.intake) {
        setCustomerIntakeStatus(json.error || "Klantlink maken mislukt.");
        return null;
      }

      setCustomerIntake(json.intake);
      setIsNewCustomerDeal(true);
      setCustomerIntakeEmail(json.intake.recipientEmail);
      setCustomerIntakeRelationId(json.intake.smartTradeRelationId
        ? String(json.intake.smartTradeRelationId)
        : "");
      setCustomerIntakeStatus(regenerate ? "Nieuwe klantlink is klaar." : "Klantlink is klaar.");
      return json.intake;
    } catch {
      setCustomerIntakeStatus("Klantlink maken mislukt.");
      return null;
    } finally {
      setCustomerIntakeBusy(false);
    }
  }

  // De klantformulieracties zijn naar de implementatiepagina verplaatst.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  async function saveCustomerIntakeRelationId() {
    if (!user || customerIntakeBusy) return;

    const relationIdText = customerIntakeRelationId.trim();
    const relationId = relationIdText ? Number(relationIdText) : null;
    if (relationId !== null && (!Number.isSafeInteger(relationId) || relationId <= 0)) {
      setCustomerIntakeStatus("Vul een geldig Smart Trade relatie-ID in.");
      return;
    }

    setCustomerIntakeBusy(true);
    setCustomerIntakeStatus("Relatie-ID wordt opgeslagen...");
    try {
      const result = await updateDealWithFallback(supabase, dealId, {
        smart_trade_relation_id: relationId,
      });
      if (result.error) {
        setCustomerIntakeStatus(`Relatie-ID opslaan mislukt: ${result.error}`);
        return;
      }
      setCustomerIntakeStatus(relationId
        ? `Smart Trade relatie-ID ${relationId} is opgeslagen.`
        : "Smart Trade relatie-ID is leeggemaakt.");
    } finally {
      setCustomerIntakeBusy(false);
    }
  }

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  async function refreshCustomerIntake() {
    if (customerIntakeBusy) return;

    setCustomerIntakeBusy(true);
    setCustomerIntakeStatus("Status wordt vernieuwd...");

    try {
      const response = await fetch(
        `/api/customer-intakes?dealId=${encodeURIComponent(dealId)}`,
        { cache: "no-store" },
      );
      const json = await response.json().catch(() => ({})) as {
        intake?: CustomerIntakeSummary | null;
        error?: string;
      };

      if (!response.ok) {
        setCustomerIntakeStatus(json.error || "Status vernieuwen mislukt.");
        return;
      }

      setCustomerIntake(json.intake ?? null);
      if (json.intake) {
        setIsNewCustomerDeal(true);
        setCustomerIntakeEmail(json.intake.recipientEmail);
        setCustomerIntakeRelationId(json.intake.smartTradeRelationId
          ? String(json.intake.smartTradeRelationId)
          : "");
      }
      setCustomerIntakeStatus(json.intake?.submittedAt
        ? "De ingevulde klantgegevens zijn ontvangen."
        : "Status is bijgewerkt.");
    } catch {
      setCustomerIntakeStatus("Status vernieuwen mislukt.");
    } finally {
      setCustomerIntakeBusy(false);
    }
  }

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  async function syncCustomerIntakeWithSmartTrade() {
    if (customerIntakeBusy || !customerIntake?.submittedAt) return;

    setCustomerIntakeBusy(true);
    setCustomerIntakeStatus(`Klantgegevens worden verwerkt in relatie ${customerIntake.smartTradeRelationId ?? ""}...`);

    try {
      const response = await fetch("/api/customer-intakes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "sync", dealId }),
      });
      const json = await response.json().catch(() => ({})) as {
        intake?: CustomerIntakeSummary | null;
        error?: string;
      };

      if (!response.ok || !json.intake) {
        setCustomerIntakeStatus(json.error || "Klantgegevens verwerken in Smart Trade mislukt.");
        return;
      }

      setCustomerIntake(json.intake);
      setCustomerIntakeStatus(
        `Klantgegevens zijn verwerkt in Smart Trade-relatie ${json.intake.smartTradeRelationId}.`,
      );
    } catch {
      setCustomerIntakeStatus("Klantgegevens verwerken in Smart Trade mislukt.");
    } finally {
      setCustomerIntakeBusy(false);
    }
  }

  async function getUsableCustomerIntake() {
    const expired = customerIntake
      ? new Date(customerIntake.expiresAt).getTime() <= Date.now()
      : false;
    const mustRegenerate = Boolean(
      customerIntake && (customerIntake.status === "revoked" || expired),
    );

    const currentRelationId = customerIntake?.smartTradeRelationId
      ? String(customerIntake.smartTradeRelationId)
      : "";
    if (
      !customerIntake
      || mustRegenerate
      || customerIntake.recipientEmail !== customerIntakeEmail.trim().toLowerCase()
      || currentRelationId !== customerIntakeRelationId.trim()
    ) {
      return saveCustomerIntake(mustRegenerate);
    }

    return customerIntake;
  }

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  async function handleCopyCustomerIntakeLink() {
    const intake = await getUsableCustomerIntake();
    if (!intake) return;

    try {
      await navigator.clipboard.writeText(intake.publicUrl);
      setCustomerIntakeStatus("Klantlink is gekopieerd.");
    } catch {
      setCustomerIntakeStatus("Kopiëren mislukt. Open de klantlink en kopieer het adres uit de browser.");
    }
  }

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  async function handleOpenCustomerIntake() {
    const targetWindow = window.open("about:blank", "_blank");
    if (targetWindow) targetWindow.opener = null;

    const intake = await getUsableCustomerIntake();
    if (!intake) {
      targetWindow?.close();
      return;
    }
    if (!targetWindow) {
      setCustomerIntakeStatus("De browser blokkeerde het nieuwe tabblad. Sta pop-ups toe en probeer opnieuw.");
      return;
    }
    targetWindow.location.href = intake.publicUrl;
  }

  async function openOutlookTemplateDraft(
    outlookWindow: Window | null,
    payload: {
      template: "customer-intake";
      dealId: string;
      recipientEmail: string;
      customerName: string;
      contactName: string;
      publicUrl?: string;
    },
    successMessage: string,
  ) {
    const returnTo = `/deals/${encodeURIComponent(dealId)}`;
    setCustomerIntakeStatus("Outlook-verbinding wordt gecontroleerd...");

    const statusResponse = await fetch(
      `/api/outlook/status?returnTo=${encodeURIComponent(returnTo)}`,
      { cache: "no-store" },
    );
    const statusJson = await statusResponse.json().catch(() => ({})) as {
      connected?: boolean;
      connectUrl?: string;
      error?: string;
    };
    if (!statusResponse.ok) {
      throw new Error(statusJson.error || "Outlook-verbinding controleren mislukt.");
    }
    if (!statusJson.connected) {
      outlookWindow?.close();
      setCustomerIntakeStatus("Outlook wordt eenmalig verbonden...");
      window.location.assign(
        statusJson.connectUrl || `/api/outlook/connect?returnTo=${encodeURIComponent(returnTo)}`,
      );
      return;
    }

    setCustomerIntakeStatus("E-mail wordt verzonden...");
    const response = await fetch(
      `/api/outlook/send?returnTo=${encodeURIComponent(returnTo)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      },
    );
    const json = await response.json().catch(() => ({})) as {
      webLink?: string;
      invitationSentAt?: string | null;
      reconnectRequired?: boolean;
      connectUrl?: string;
      error?: string;
    };

    if (json.reconnectRequired && json.connectUrl) {
      outlookWindow?.close();
      setCustomerIntakeStatus("Outlook moet opnieuw worden verbonden...");
      window.location.assign(json.connectUrl);
      return;
    }
    if (!response.ok || !json.webLink) {
      throw new Error(json.error || "E-mail verzenden mislukt.");
    }

    setCustomerIntake(current => current ? {
      ...current, invitationSentAt: json.invitationSentAt || new Date().toISOString(),
    } : current);
    if (outlookWindow) {
      outlookWindow.location.href = json.webLink;
    } else {
      window.location.assign(json.webLink);
    }
    setCustomerIntakeStatus(successMessage);
  }

  async function handleOutlookDraft() {
    const recipientEmail = customerIntakeEmail.trim().toLowerCase();
    if (!recipientEmail || !/^\S+@\S+\.\S+$/.test(recipientEmail)) {
      setCustomerIntakeStatus("Vul eerst een geldig e-mailadres van de klant in.");
      return;
    }
    if (customerOutlookBusy || customerIntakeSent) return;

    const outlookWindow = window.open("about:blank", "_blank");
    if (outlookWindow) outlookWindow.opener = null;
    setCustomerOutlookBusy(true);

    try {
      if (!await saveCustomerEmail()) {
        outlookWindow?.close();
        return;
      }
      const intake = await getUsableCustomerIntake();
      if (!intake) {
        outlookWindow?.close();
        return;
      }

      await openOutlookTemplateDraft(
        outlookWindow,
        {
          template: "customer-intake",
          dealId,
          recipientEmail,
          customerName,
          contactName,
          publicUrl: intake.publicUrl,
        },
        "E-mail met klantlink is verzonden.",
      );
    } catch (error) {
      outlookWindow?.close();
      setCustomerIntakeStatus(
        error instanceof Error ? error.message : "E-mail verzenden mislukt.",
      );
    } finally {
      setCustomerOutlookBusy(false);
    }
  }

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  async function handleCustomerIntakePdf() {
    setCustomerIntakeStatus("PDF van het klantformulier wordt gemaakt...");
    const fallbackContact = splitCustomerContactName(contactName);

    try {
      await exportCustomerIntakePdf({
        customerName,
        formData: customerIntake?.formData ?? {
          deliveryName: customerName,
          deliveryStreet: "",
          deliveryNumber: "",
          deliveryPostcode: "",
          deliveryCity: "",
          phone: "",
          mobile: "",
          generalEmail: "",
          website: "",
          vatNumber: "",
          chamberOfCommerceNumber: "",
          postalStreet: "",
          postalNumber: "",
          postalPostcode: "",
          postalCity: "",
          contactFirstName: fallbackContact.firstName,
          contactLastName: fallbackContact.lastName,
          contactName,
          contactPhone: "",
          contactEmail: customerIntakeEmail,
          invoiceDelivery: "",
          administrationEmail: "",
          administrationFirstName: "",
          administrationLastName: "",
          administrationContact: "",
          administrationPhone: "",
          directDebit: "",
          directDebitAccountHolder: "",
          directDebitBankAccount: "",
          directDebitConsent: "",
        },
      });
      setCustomerIntakeStatus(customerIntake?.submittedAt
        ? "Ingevuld klantformulier is als PDF gemaakt."
        : "Leeg klantformulier is gemaakt.");
    } catch {
      setCustomerIntakeStatus("PDF van het klantformulier maken mislukt.");
    }
  }

  const customerIntakeSent = Boolean(customerIntake?.invitationSentAt || customerIntake?.submittedAt);

  const newCustomerMailMissingFields = [
    !customerIntake?.submittedAt ? "klantformulier" : "",
    !implementation?.administration_name?.trim() ? "administratie" : "",
    !implementation?.planned_go_live_date?.trim() ? "livegang" : "",
    !implementation?.financial_package?.trim() ? "financieel pakket" : "",
  ].filter(Boolean);
  const newCustomerMailReady = newCustomerMailMissingFields.length === 0;
  const canArchiveDeal = Boolean(
    user && (role === "admin" || dealOwnerId === user.id),
  );
  const canEditDeal = Boolean(
    user && (
      canViewAllDeals(role) ||
      dealOwnerId === user.id
    ),
  );
  const approvalExpired = Boolean(
    approvalStatus === "open" &&
    approvalExpiresAt &&
    new Date(approvalExpiresAt).getTime() <= Date.now(),
  );
  const assetsComplete = Boolean(
    assetOverview && assetOverview.total > 0 && assetOverview.createdCount === assetOverview.total && (!assetOverview.packageSwitch || assetOverview.packageSwitch.completed),
  );
  const assetsPending = Boolean(assetOverview?.pendingCount);
  if (loading) {
    return <div className="save-status">Deal wordt geladen...</div>;
  }

  return (
    <div className="page-shell">
      <div className="container deal-detail-page">
        <header className="brand-hero card">
          <div>
            <div className="brand-mark">Smart Trade</div>
            <h1>{isAssetsExpansionDeal ? "Uitbreiding detail" : "Deal detail en herberekening"}</h1>
            <p>
              {isAssetsExpansionDeal
                ? "Deze deal bevat alleen de geselecteerde uitbreiding vanuit Assets."
                : "Open jouw opgeslagen deal als volledige calculator, wijzig gebruikers, modules of pakket en sla de nieuwe berekening weer op."}
            </p>
          </div>
          <div className="brand-actions">
            {!focusMode ? (
              <Link href="/deals" className="secondary-button"><ArrowLeft size={16} /> Terug naar deals</Link>
            ) : null}
            {implementation && !focusMode ? (
              <Link href={`/implementatie/${implementation.id}`} className="primary-button">
                <ClipboardCheck size={16} /> Open implementatie
              </Link>
            ) : null}
            {canArchiveDeal && !isAssetsExpansionDeal && !implementation ? (
              <button
                type="button"
                className="primary-button"
                onClick={() => void handleStartImplementation()}
                disabled={implementationBusy || archiveBusy}
              >
                <ClipboardCheck size={16} />
                {implementationBusy ? "Implementatie starten..." : "Nieuwe klant - start implementatie"}
              </button>
            ) : null}
            {canArchiveDeal ? (
              <button
                type="button"
                className="secondary-button"
                onClick={() => void handleArchiveToggle()}
                disabled={archiveBusy || implementationBusy}
              >
                {archivedAt ? <ArchiveRestore size={16} /> : <Archive size={16} />}
                {archiveBusy
                  ? archivedAt
                    ? "Terugzetten..."
                    : "Archiveren..."
                  : archivedAt
                    ? "Terugzetten naar actief"
                    : "Klaar en archiveren"}
              </button>
            ) : null}
            <StatusPill tone={implementation ? "success" : archivedAt ? "neutral" : "success"}>
              {implementation ? "Implementatie gestart" : archivedAt ? "Gearchiveerd" : "Versie 8"}
            </StatusPill>
            {acceptedAt ? (
              <StatusPill tone="success">{isManualApproval ? "Handmatig akkoord" : "Klant akkoord"}</StatusPill>
            ) : approvalRequestedAt ? (
              <StatusPill tone={approvalExpired ? "danger" : "warning"}>
                {approvalExpired ? "Akkoordlink verlopen" : "Wacht op akkoord"}
              </StatusPill>
            ) : approvalStatus === "revoked" ? (
              <StatusPill tone="warning">Nieuwe akkoordlink nodig</StatusPill>
            ) : null}
            {!canEditDeal ? <StatusPill tone="neutral">Alleen lezen</StatusPill> : null}
          </div>
        </header>

        {!acceptedAt && previousApproval?.acceptedAt && !previousApproval.acceptedByName.startsWith("Zonder akkoord doorgezet door ") ? (
          <div className="deal-approval-summary pending">
            <div>
              <span>Eerder offerteakkoord</span>
              <strong>{previousApproval.acceptedByName.startsWith("Handmatig akkoord vastgelegd door ") ? "Handmatig akkoord vastgelegd" : "Eerdere offerte geaccepteerd"}</strong>
            </div>
            <p>{formatApprovalDate(previousApproval.acceptedAt)} · De huidige offerte is gewijzigd sinds deze registratie.</p>
          </div>
        ) : null}

        <div className="kpi-grid">
          {isAssetsExpansionDeal ? (
            expansionPriceComparison ? (
              <>
                <StatCard title="Huidige maandprijs" value={euro.format(expansionPriceComparison.currentMonthly)} icon={FileText} sublabel="Voor deze uitbreiding" />
                <StatCard title="Nieuwe maandprijs" value={euro.format(expansionPriceComparison.newMonthly)} icon={Users} sublabel={`Toename ${euro.format(expansionTotals.monthly)} p/m`} />
                <StatCard title="Eenmalig" value={euro.format(implementationTotal)} icon={Package} sublabel={travelCostTotal > 0 ? "Incl. reiskosten" : "Implementatie en setup"} />
              </>
            ) : (
              <>
                <StatCard title="Regels" value={String(assetsExpansion?.lines.length ?? 0)} icon={FileText} sublabel="Geselecteerde uitbreidingen" />
                <StatCard title="Maandbedrag" value={euro.format(expansionTotals.monthly)} icon={Users} sublabel="Alleen deze uitbreiding" />
                <StatCard title="Setup" value={euro.format(implementationTotal)} icon={Package} sublabel={travelCostTotal > 0 ? "Incl. reiskosten" : "Eenmalige kosten"} />
              </>
            )
          ) : (
            <>
              <StatCard
                title="Gebruikers"
                value={String(totalUsers)}
                icon={Users}
                sublabel={planningAppUsers > 0
                  ? `1 hoofdgebruiker + ${smartTradeExtraUsers} extra + ${planningAppUsers} planningapp`
                  : "1 hoofdgebruiker + extra gebruikers"}
              />
              <StatCard title="Maandprijs" value={euro.format(monthlyTotal)} icon={FileText} sublabel="ex. BTW" />
              <StatCard
                title={developmentTotal > 0 ? "Eenmalig" : "Implementatie"}
                value={euro.format(oneTimeTotal)}
                icon={Package}
                sublabel={developmentTotal > 0 ? "Implementatie en ontwikkelingen" : `${formatDays(implementationDays)} implementatie`}
              />
            </>
          )}
        </div>

        {!canEditDeal ? (
          <div className="save-status deal-read-only-note">
            Deze deal hoort bij een andere sales consultant. Je kunt hem vanuit jouw implementatie volledig bekijken, maar niet wijzigen.
          </div>
        ) : null}

        <fieldset className="deal-access-fieldset" disabled={!canEditDeal}>
        <div className="grid-main">
          <section className="card panel">
            <div className="top-row">
              <div>
                <div className="eyebrow">Deal detail</div>
                <h2 className="headline">{isAssetsExpansionDeal ? "Offertegegevens" : "Calculator invoer"}</h2>
                <div className="subtext">
                  {isAssetsExpansionDeal
                    ? "Controleer klant, contactpersoon en sales consultant voor deze uitbreiding."
                    : "Je werkt hier weer vanuit de originele invoervelden, niet alleen op de eindbedragen."}
                </div>
              </div>
              <StatusPill tone="warning">{isAssetsExpansionDeal ? "Uitbreiding" : `Automatisch: ${activeResult.name}`}</StatusPill>
            </div>

            <div className="section">
              <div className="field-grid-2">
                <TextInput label="Klantnaam" value={customerName} onChange={setCustomerName} />
                <TextInput label="Titel voorstel" value={quoteTitle} onChange={setQuoteTitle} />
                <TextInput label="Contactpersoon" value={contactName} onChange={setContactName} />
                <label className="input-wrap">
                  <span className="input-label">Sales consultant</span>
                  <select
                    className="input"
                    value={dealOwnerId ?? ""}
                    disabled={!salesConsultantsLoaded || salesConsultantBusy || (role === "consultant" && dealOwnerId !== user?.id)}
                    onChange={(event) => void handleSalesConsultantChange(event.currentTarget.value)}
                  >
                    {!salesConsultantsLoaded ? <option value="">Gebruikers laden...</option> : null}
                    {dealOwnerId && !salesConsultants.some((consultant) => consultant.id === dealOwnerId) ? (
                      <option value={dealOwnerId}>{salesName || "Huidige consultant"}</option>
                    ) : null}
                    {salesConsultants.map((consultant) => (
                      <option key={consultant.id} value={consultant.id}>
                        {getProfileDisplayName(consultant) || consultant.email || "Naam ontbreekt"}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </div>

            {isAssetsExpansionDeal ? (
              <>
                <div className="section">
                  <div className="section-title"><FileText size={16} /> Uitbreidingsregels</div>
                  <div className="expansion-line-list">
                    {assetsExpansion?.lines.map((line, index) => (
                      <div key={`${line.group}-${line.label}-${index}`} className="expansion-line-row">
                        <div className="expansion-line-main">
                          <strong className="expansion-line-title">{line.quantity}x {line.label}</strong>
                          <span className="expansion-line-meta">
                            {line.group} · {getExpansionCadenceLabel(line)}
                            {line.group === "Diversen" ? ` · Artikel ${line.miscellaneousKind === "development" ? "390" : line.miscellaneousKind === "consultancy" ? "389" : "782"}` : ""}
                            {line.note ? ` · ${line.note}` : ""}
                          </span>
                        </div>
                        <strong className="expansion-line-price">{formatExpansionAmount(line)}</strong>
                      </div>
                    ))}
                  </div>
                </div>

                <DealAttachments dealId={dealId} />
                <div className="section">
                  <div className="section-title"><MapPin size={16} /> Reiskosten</div>
                  <div className="calculator-module-grid travel-toggle-grid">
                    <label className={`calculator-module-card travel-toggle-card ${effectiveIncludeTravelCosts ? "active" : ""}`}>
                      <input
                        type="checkbox"
                        checked={effectiveIncludeTravelCosts}
                        disabled={!canCalculateTravelCosts}
                        onChange={(event) => setIncludeTravelCosts(event.target.checked)}
                      />
                      <span className="calculator-module-main">
                        <strong>{canCalculateTravelCosts ? "Setup inclusief reiskosten" : "Geen reiskosten voor geselecteerde modules"}</strong>
                        <span>
                          {canCalculateTravelCosts
                            ? `${formatDays(travelImplementationDays)} x ${euro.format(travelCostQuote?.pricePerDay ?? 0)}`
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
                        onChange={(event) => setTravelPostcodePrefix(normalizePostcodePrefix(event.target.value))}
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
                          <span>Reiskosten</span>
                          <strong>{euro.format(travelCostTotal)}</strong>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

              </>
            ) : (
              <>
                <div className="section">
                  <div className="section-title"><Users size={16} /> Extra gebruikers</div>
                  <ExtraUserOffer
                    packageName={activeResult.name}
                    licenseExtra={activeResult.licenseExtra}
                    supportExtra={activeResult.supportExtra}
                    includeSupport={includeSupport}
                    extraUsers={extraUsers}
                    chauffeurExtraUsers={chauffeurExtraUsers}
                    planningAppUsers={planningAppUsers}
                    planningAppUserMonthly={pricingConfig.planningAppUserMonthly}
                    onExtraUsersChange={setExtraUsers}
                    onChauffeurExtraUsersChange={setChauffeurExtraUsers}
                    onPlanningAppUsersChange={setPlanningAppUsers}
                  />
                  <div className="field-grid-2 extra-user-correction">
                    <NumberInput label="Correctie implementatie (€)" value={manualImplementationAdjustment} onChange={setManualImplementationAdjustment} step={0.01} />
                  </div>
                </div>

                <div className="section">
                  <div className="section-title"><MapPin size={16} /> Reiskosten</div>
                  <div className="calculator-module-grid travel-toggle-grid">
                    <label className={`calculator-module-card travel-toggle-card ${effectiveIncludeTravelCosts ? "active" : ""}`}>
                      <input
                        type="checkbox"
                        checked={effectiveIncludeTravelCosts}
                        disabled={!canCalculateTravelCosts}
                        onChange={(event) => setIncludeTravelCosts(event.target.checked)}
                      />
                      <span className="calculator-module-main">
                        <strong>Prijs implementatie inclusief reiskosten</strong>
                        <span>{formatDays(travelImplementationDays)} x {euro.format(travelCostQuote?.pricePerDay ?? 0)}</span>
                      </span>
                      <span className="calculator-module-state">{effectiveIncludeTravelCosts ? "Aan" : "Uit"}</span>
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
                        onChange={(event) => setTravelPostcodePrefix(normalizePostcodePrefix(event.target.value))}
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
                          <span>Reiskosten</span>
                          <strong>{euro.format(travelCostTotal)}</strong>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="section">
                  <div className="section-title"><LifeBuoy size={16} /> Support</div>
                  <div className="calculator-module-grid">
                    <label className={`calculator-module-card ${includeSupport ? "active" : ""}`}>
                      <input
                        type="checkbox"
                        checked={includeSupport}
                        onChange={(event) => setIncludeSupport(event.target.checked)}
                      />
                      <span className="calculator-module-main">
                        <strong>Supportcontract Smart Trade {activeResult.name}</strong>
                        <span>{euro.format(activeResult.supportMonthly)} p/m voor {totalUsers} gebruikers</span>
                      </span>
                      <span className="calculator-module-state">{includeSupport ? "Aan" : "Uit"}</span>
                    </label>
                  </div>
                </div>

                <div className="section">
                  <div className="section-title"><Boxes size={16} /> Klantportaal</div>
                  <div className="calculator-module-grid">
                    {pricingConfig.customerPortalOptions.map((option) => {
                      const active = selectedCustomerPortalOptionKeys.includes(option.key);

                      return (
                        <label key={option.key} className={`calculator-module-card ${active ? "active" : ""}`}>
                          <input
                            type="checkbox"
                            checked={active}
                            onChange={(event) => toggleCustomerPortalOption(option.key, event.target.checked)}
                          />
                          <span className="calculator-module-main">
                            <strong>{option.name}</strong>
                            <span>{euro.format(option.monthlyPrice)} p/m</span>
                          </span>
                          <span className="calculator-module-state">{active ? "Aan" : "Uit"}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>

                <div className="section">
                  <div className="section-title"><Calculator size={16} /> Smart Connect</div>
                  <div className="field-grid-2">
                    <label className="input-wrap">
                      <span className="input-label">Connecties</span>
                      <NumberStepper
                        ariaLabel="Smart Connect connecties"
                        min={0}
                        value={smartConnectConnections}
                        onChange={(nextValue) => setSmartConnectConnections(Math.max(0, Math.floor(nextValue)))}
                      />
                    </label>

                    <div className="input-wrap">
                      <span className="input-label">Prijs</span>
                      <div className="summary-list">
                        <div><span>Aantal</span><strong>{formatConnectionCount(smartConnectPricing.connectionCount)}</strong></div>
                        {smartConnectPricing.baseTier ? (
                          <div>
                            <span>Staffel {formatConnectionCount(smartConnectPricing.baseTier.connections)}</span>
                            <strong>{euro.format(smartConnectPricing.baseTier.monthlyPrice)} p/m</strong>
                          </div>
                        ) : null}
                        {smartConnectPricing.extraConnections > 0 ? (
                          <div>
                            <span>{smartConnectPricing.extraConnections} extra connecties</span>
                            <strong>{euro.format(smartConnectPricing.extraMonthly)} p/m</strong>
                          </div>
                        ) : null}
                        <div className="total-row"><span>Smart Connect</span><strong>{euro.format(smartConnectPricing.monthlyTotal)} p/m</strong></div>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="section">
                  <div className="section-title"><Package size={16} /> Pakket</div>
                  <div className="package-grid">
                    {packages.map((pkg) => {
                      const isActive = pkg.key === activeResult.key;
                      return (
                        <button key={pkg.key} type="button" className={`package-button ${isActive ? "active" : ""}`} onClick={() => setSelectedPackage(pkg.key)}>
                          <div className="package-header">
                            <div>
                              <div className="package-name">{pkg.name}</div>
                              <div className="muted">{pkg.includedModules} inbegrepen modules</div>
                            </div>
                            {isActive ? <CheckCircle2 size={18} /> : null}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="section">
                  <div className="section-title"><SlidersHorizontal size={16} /> Modules</div>
                  <div className="calculator-module-grid">
                    {modules.map((module) => {
                      const active = (effectiveQuantities[module.key] ?? 0) > 0;
                      const isIncludedWithDrivers = module.key === "digitaleOndertekening"
                        && isDigitalSignatureIncludedForChauffeurUsers(chauffeurExtraUsers);
                      const displayedModule = getEffectiveModuleConfig(module, effectiveQuantities, chauffeurExtraUsers);

                      return (
                        <label key={module.key} className={`calculator-module-card ${active ? "active" : ""}`}>
                          <input
                            type="checkbox"
                            checked={active}
                            disabled={isIncludedWithDrivers}
                            onChange={(event) => setModuleChecked(module.key, event.target.checked)}
                          />
                          <span className="calculator-module-main">
                            <strong>{module.name}</strong>
                            <span>{euro.format(displayedModule.monthlyPrice)} p/m</span>
                          </span>
                          <span className="calculator-module-state">{isIncludedWithDrivers ? "Inbegrepen" : active ? "Aan" : "Uit"}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>

                <ExtraAdministrationsEditor onSave={handleSave} names={extraAdministrationNames} onNamesChange={setExtraAdministrationNames} value={extraAdministrations} onChange={setExtraAdministrations} packageConfig={activePackage} includeSupport={includeSupport} />
                <div className="section">
                  <div className="section-title"><Code2 size={16} /> Ontwikkelingen</div>
                  <DevelopmentLinesEditor
                    lines={developmentLines}
                    hourlyRate={developmentHourlyRate}
                    onChange={setDevelopmentLines}
                  />
                </div>
              </>
            )}
          </section>

          <section className="stack-4">
            <div className="card panel">
              <div className="top-row">
                <div>
                  <div className="eyebrow">Herberekend</div>
                  <h2 className="headline">{isAssetsExpansionDeal ? "Uitbreiding" : activeResult.name}</h2>
                </div>
                <StatusPill tone="success">{isAssetsExpansionDeal ? "Assets offerte" : "Live berekening"}</StatusPill>
              </div>

              <div className="stats-grid">
                {isAssetsExpansionDeal ? (
                  expansionPriceComparison ? (
                    <>
                      <div className="soft-card"><div className="kpi-title">Huidig p/m</div><div className="big-number">{euro.format(expansionPriceComparison.currentMonthly)}</div></div>
                      <div className="soft-card"><div className="kpi-title">Uitbreiding p/m</div><div className="big-number">+ {euro.format(expansionTotals.monthly)}</div></div>
                      <div className="soft-card"><div className="kpi-title">Nieuw p/m</div><div className="big-number">{euro.format(expansionPriceComparison.newMonthly)}</div></div>
                      <div className="soft-card"><div className="kpi-title">Eenmalig</div><div className="big-number">{euro.format(implementationTotal)}</div></div>
                    </>
                  ) : (
                    <>
                      <div className="soft-card"><div className="kpi-title">Maand</div><div className="big-number">{euro.format(expansionTotals.monthly)}</div></div>
                      <div className="soft-card"><div className="kpi-title">Jaar</div><div className="big-number">{euro.format(expansionTotals.annual)}</div></div>
                      <div className="soft-card"><div className="kpi-title">Setup</div><div className="big-number">{euro.format(implementationTotal)}</div></div>
                      <div className="soft-card"><div className="kpi-title">Regels</div><div className="big-number">{assetsExpansion?.lines.length ?? 0}</div></div>
                    </>
                  )
                ) : (
                  <>
                    <div className="soft-card"><div className="kpi-title">Licentie p/m</div><div className="big-number">{euro.format(licenseWithModulesMonthly)}</div></div>
                    <div className="soft-card"><div className="kpi-title">Support p/m</div><div className="big-number">{euro.format(supportMonthly)}</div></div>
                    <div className="soft-card"><div className="kpi-title">Uitbreidingen p/m</div><div className="big-number">{euro.format(expansionMonthlyTotal)}</div></div>
                  </>
                )}
              </div>

              <div className="proposal-grid">
                <div className="soft-card">
                  <div className="section-title"><FileText size={16} /> Prijsopbouw</div>
                  <div className="summary-list">
                    {isAssetsExpansionDeal ? (
                      <>
                        {expansionPriceComparison ? (
                          <>
                            {expansionPriceComparison.source ? <p className="subtext">{expansionPriceComparison.source === "contracts" ? "Huidige prijzen volgens actieve contractafspraken." : "Huidige prijzen zijn een schatting volgens de standaardprijslijst."}</p> : null}
                            <div><span>Pakket, gebruikers, support en modules</span><strong>{euro.format(expansionPriceComparison.currentPackageMonthly)}</strong></div>
                            <div><span>Klantportaal</span><strong>{euro.format(expansionPriceComparison.currentCustomerPortalMonthly)}</strong></div>
                            <div><span>Smart Connect</span><strong>{euro.format(expansionPriceComparison.currentSmartConnectMonthly)}</strong></div>
                            <div><span>Huidige maandprijs</span><strong>{euro.format(expansionPriceComparison.currentMonthly)}</strong></div>
                            <div><span>Uitbreiding per maand</span><strong>+ {euro.format(expansionTotals.monthly)}</strong></div>
                            <div className="total-row"><span>Nieuwe maandprijs</span><strong>{euro.format(expansionPriceComparison.newMonthly)}</strong></div>
                            {(expansionPriceComparison.currentAnnual > 0 || expansionPriceComparison.newAnnual > 0) ? (
                              <>
                                <div><span>Huidige servicekosten per jaar</span><strong>{euro.format(expansionPriceComparison.currentAnnual)}</strong></div>
                                <div><span>Uitbreiding servicekosten per jaar</span><strong>+ {euro.format(expansionTotals.annual)}</strong></div>
                                <div className="total-row"><span>Nieuwe servicekosten per jaar</span><strong>{euro.format(expansionPriceComparison.newAnnual)}</strong></div>
                              </>
                            ) : null}
                          </>
                        ) : (
                          <>
                            <div className="total-row"><span>Maandbedrag</span><strong>{euro.format(expansionTotals.monthly)}</strong></div>
                            {expansionTotals.annual > 0 ? <div><span>Jaarbedrag</span><strong>{euro.format(expansionTotals.annual)}</strong></div> : null}
                          </>
                        )}
                        {expansionTotals.once > 0 ? <div><span>Setup en diversen</span><strong>{euro.format(expansionTotals.once)}</strong></div> : null}
                        {effectiveIncludeTravelCosts && travelCostQuote ? (
                          <div>
                            <span>
                              Reiskosten ({Math.ceil(travelImplementationDays)} {Math.ceil(travelImplementationDays) === 1 ? "afspraak" : "afspraken"} op locatie)
                            </span>
                            <strong>{euro.format(travelCostTotal)}</strong>
                          </div>
                        ) : null}
                        <div className="total-row"><span>Eenmalig totaal</span><strong>{euro.format(implementationTotal)}</strong></div>
                      </>
                    ) : (
                      <PriceBreakdown summary={{
                        licenseMonthly: licenseWithModulesMonthly,
                        supportMonthly,
                        customerPortalMonthly: customerPortalMonthlyTotal,
                        smartConnectMonthly: smartConnectPricing.monthlyTotal,
                        extraAdministrationsMonthly,
                        monthlyTotal,
                        implementationBase: activeResult.implementationBase,
                        implementationAdjustment: manualImplementationAdjustment,
                        travelCosts: travelCostTotal,
                        onSiteAppointments: effectiveIncludeTravelCosts && travelCostQuote
                          ? Math.ceil(travelImplementationDays)
                          : 0,
                        implementationTotal,
                        developmentHours: developmentLines.reduce((sum, line) => sum + Math.max(0, line.hours), 0),
                        developmentTotal,
                        oneTimeTotal,
                      }} />
                    )}
                  </div>
                </div>

                <div className="proposal-card">
                  <div className="proposal-brand">{isAssetsExpansionDeal ? "Offerte samenvatting" : quoteTitle || "Prijsvoorstel"}</div>
                  <div className="proposal-title">{isAssetsExpansionDeal ? quoteTitle || "Uitbreiding" : activeResult.name}</div>
                  <div className="proposal-meta">{customerName || "Nog niet ingevuld"} · {contactName || "Geen contactpersoon"}</div>
                  <div className="proposal-total">{euro.format(isAssetsExpansionDeal ? expansionPriceComparison?.newMonthly ?? expansionTotals.monthly : monthlyTotal)} p/m</div>
                  {isAssetsExpansionDeal && expansionPriceComparison ? (
                    <>
                      <div className="proposal-sub">Huidig {euro.format(expansionPriceComparison.currentMonthly)} p/m · uitbreiding + {euro.format(expansionTotals.monthly)} p/m</div>
                      {implementationTotal > 0 ? <div className="proposal-sub">Eenmalig: {euro.format(implementationTotal)}</div> : null}
                    </>
                  ) : isAssetsExpansionDeal && implementationTotal === 0 ? (
                    <div className="proposal-sub">{assetsExpansion?.lines.length ?? 0} uitbreidingsregel{assetsExpansion?.lines.length === 1 ? "" : "s"}</div>
                  ) : (
                    <div className="proposal-sub">Eenmalig: {euro.format(oneTimeTotal)}</div>
                  )}
                </div>
              </div>

              <div className="section">
                <div className="section-title"><FileText size={16} /> Offerte layout</div>
                <div className="quote-layout-grid">
                  {QUOTE_LAYOUTS.map((layout) => {
                    const active = layout.key === quoteLayout;

                    return (
                      <button
                        key={layout.key}
                        type="button"
                        className={`quote-layout-option ${active ? "active" : ""}`}
                        onClick={() => {
                          setQuoteLayout(layout.key);
                          setQuoteLayoutManuallySelected(true);
                        }}
                      >
                        <strong>{layout.name}</strong>
                        <span>{layout.description}</span>
                      </button>
                    );
                  })}
                </div>
                <div className="quote-outlook-controls">
                  <label className="input-wrap">
                    <span className="input-label">E-mailadres klant</span>
                    <input
                      className="input"
                      type="email"
                      value={customerIntakeEmail}
                      onChange={(event) => setCustomerIntakeEmail(event.target.value)}
                      onBlur={() => void saveCustomerEmail()}
                      placeholder="naam@bedrijf.nl"
                    />
                  </label>
                  <button
                    type="button"
                    className="primary-button"
                    disabled={quoteOutlookBusy}
                    onClick={() => void handleQuoteOutlookDraft()}
                  >
                    <Mail size={16} />
                    {quoteOutlookBusy ? "Verzenden..." : "Direct verzenden via Outlook"}
                  </button>
                </div>
                {quoteOutlookLink ? (
                  <div className="button-row compact quote-outlook-fallback">
                    <a
                      href={quoteOutlookLink}
                      className="secondary-button"
                      target="_blank"
                      rel="noreferrer"
                    >
                      <ExternalLink size={16} />
                      Verzonden items openen
                    </a>
                  </div>
                ) : null}
                <div className={`deal-approval-summary ${acceptedAt ? "accepted" : approvalRequestedAt ? "pending" : "idle"}`}>
                  <div>
                    <span>Akkoord klant</span>
                    <strong>
                      {acceptedAt
                        ? isManualApproval ? "Handmatig akkoord vastgelegd" : "Offerte geaccepteerd"
                        : approvalRequestedAt
                          ? approvalExpired
                            ? "Akkoordlink is verlopen"
                            : "Wachten op akkoord"
                          : approvalStatus === "revoked"
                            ? "Offerte gewijzigd"
                            : "Nog niet verstuurd"}
                    </strong>
                  </div>
                  <p>
                    {acceptedAt
                      ? `${acceptedByName || "Klant"}${acceptedByEmail ? ` · ${acceptedByEmail}` : ""} · ${formatApprovalDate(acceptedAt)}`
                      : approvalRequestedAt
                        ? `Klaargezet op ${formatApprovalDate(approvalRequestedAt)}${approvalExpiresAt ? ` · geldig tot ${formatApprovalDate(approvalExpiresAt)}` : ""}`
                        : approvalStatus === "revoked"
                          ? "De offertegegevens zijn gewijzigd. Maak via Outlook een nieuwe mail met een nieuwe akkoordlink."
                          : "Bij het verzenden via Outlook wordt automatisch een beveiligde akkoordlink toegevoegd."}
                  </p>
                  {approvalStatus ? (
                    <button
                      type="button"
                      className="secondary-button deal-approval-refresh"
                      onClick={() => void refreshDealApproval()}
                    >
                      <RefreshCw size={15} /> Status vernieuwen
                    </button>
                  ) : null}
                </div>
                {acceptedAt && fulfillment ? (
                  <div className="save-status" role="status">
                    {fulfillment.message ?? (fulfillment.status === "done" ? "De verkooporder en het implementatieticket zijn aangemaakt." : "Sales verwerkt de verkooporder en het implementatieticket automatisch.")}
                    {fulfillment.orderIds?.length ? ` Verkooporder: ${fulfillment.orderIds.join(", ")}.` : ""}
                    {fulfillment.ticketId ? ` Implementatieticket: ${fulfillment.ticketId}.` : ""}
                  </div>
                ) : null}
                {canEditDeal && !acceptedAt ? (
                  <div className="deal-approval-actions">
                    <button
                      type="button"
                      className="primary-button"
                      disabled={manualApprovalBusy}
                      aria-expanded={manualApprovalOpen}
                      aria-controls="deal-manual-approval-form"
                      onClick={() => {
                        setManualApprovalError("");
                        setManualApprovalOpen(!manualApprovalOpen);
                      }}
                    >
                      <CheckCircle2 size={16} /> Handmatig akkoord vastleggen
                    </button>
                    <form
                      id="deal-manual-approval-form"
                      hidden={!manualApprovalOpen}
                      onSubmit={(event) => {
                        event.preventDefault();
                        const reason = new FormData(event.currentTarget).get("reason");
                        if (typeof reason === "string") void handleManualApproval(reason);
                      }}
                    >
                      {manualApprovalOpen ? (
                        <fieldset className="deal-approval-fields" disabled={manualApprovalBusy} aria-label="Handmatig akkoord vastleggen">
                          <label className="input-wrap">
                            <span className="input-label">Reden</span>
                            <textarea className="textarea" name="reason" rows={3} maxLength={4000} required />
                          </label>
                          {manualApprovalError ? <div className="save-status" role="alert">{manualApprovalError}</div> : null}
                          <button type="submit" className="primary-button">
                            {manualApprovalBusy ? "Opslaan..." : "Opslaan"}
                          </button>
                        </fieldset>
                      ) : null}
                    </form>
                  </div>
                ) : null}
                {isNewCustomerDeal && !canEditDeal && !acceptedAt ? (
                  <label className="deal-manual-approval">
                    <input
                      type="checkbox"
                      checked={false}
                      disabled={manualApprovalBusy}
                      onChange={(event) => void handleManualCustomerApproval(event.target.checked)}
                    />
                    <span>
                      <strong>Klant heeft akkoord gegeven</strong>
                      <small>Leg een mondeling of per e-mail ontvangen akkoord handmatig vast.</small>
                    </span>
                    <em>{manualApprovalBusy ? "Opslaan..." : "Akkoord vastleggen"}</em>
                  </label>
                ) : null}
              </div>

              {!isAssetsExpansionDeal && assetsExpansion?.lines?.length ? (
                <div className="section">
                  <div className="section-title"><FileText size={16} /> Uitbreidingen vanuit Assets</div>
                  <div className="summary-list">
                    {assetsExpansion.lines.map((line, index) => (
                      <div key={`${line.group}-${line.label}-${index}`}>
                        <span>{line.quantity}x {line.label}</span>
                        <strong>{formatExpansionAmount(line)}</strong>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}

              <div className="section">
                <TextArea label="Notities" value={notes} onChange={setNotes} placeholder="Interne of commerciële notities" />
                <div className="button-row quote-form-actions">
                  <button type="button" className="primary-button" onClick={() => void handleSave()}><CloudUpload size={16} /> Opslaan en herberekenen</button>
                  <button type="button" className="secondary-button" onClick={() => void handlePdfExport()}><Download size={16} /> Exporteer PDF</button>
                </div>
                {status ? <div className="save-status">{status}</div> : null}
              </div>
            </div>
          </section>
        </div>

        {isAssetsExpansionDeal ? (
          <section className="card panel">
            <div className="top-row">
              <div>
                <div className="eyebrow">Offerte</div>
                <h2 className="headline">Toelichting offerte</h2>
                <p className="subtext">
                  Schrijf hier de begeleidende tekst die de klant op de uitbreidingen-offerte leest.
                </p>
              </div>
              <div className="icon-badge"><FileText size={26} /></div>
            </div>

            <TextArea
              label="Begeleidende tekst"
              value={assetsExpansion?.guidanceText ?? ""}
              onChange={(guidanceText) => setAssetsExpansion((currentExpansion) => (
                currentExpansion ? { ...currentExpansion, guidanceText } : currentExpansion
              ))}
              placeholder="Bijvoorbeeld: Met deze uitbreiding kunnen jullie..."
            />
          </section>
        ) : null}

        {!isAssetsExpansionDeal && implementation ? (
          <section className="card panel customer-intake-panel">
            <div className="top-row customer-intake-heading">
              <div>
                <div className="eyebrow">Implementatie</div>
                <h2 className="headline">Vervolg nieuwe klant</h2>
                <div className="subtext">
                  Bereid de interne nieuwe klantmail, het implementatieticket en de implementatieorder vanuit deze deal voor.
                </div>
              </div>
              <StatusPill tone="success">Implementatie actief</StatusPill>
            </div>

            <div className="implementation-communication-stack">
              <article className="implementation-communication-card">
                <div className="implementation-communication-icon"><FileText size={22} /></div>
                <div className="implementation-communication-copy">
                  <span>Klantformulier</span>
                  <strong>
                    {customerIntake?.submittedAt
                      ? "Ontvangen van de klant"
                      : customerIntakeSent
                        ? "Verstuurd naar de klant"
                        : customerIntake
                        ? "Klaar om te versturen"
                        : "Nog niet verstuurd"}
                  </strong>
                  <p>
                    {customerIntake?.submittedAt
                      ? "De ingevulde gegevens zijn ontvangen en staan klaar voor de implementatie."
                      : customerIntakeSent
                        ? "Het klantformulier is verstuurd. We wachten op de ingevulde gegevens."
                        : "Verzend het klantformulier direct via Outlook. Het e-mailadres uit Offerte layout wordt gebruikt."}
                  </p>
                </div>
                <button
                  type="button"
                  className="primary-button"
                  disabled={customerIntakeBusy || customerOutlookBusy || customerIntakeSent}
                  title={customerIntakeSent
                    ? "Het klantformulier is al verstuurd of ontvangen"
                    : customerIntakeEmail.trim()
                    ? "Maak een e-mail met het klantformulier"
                    : "Vul eerst het e-mailadres van de klant in bij Offerte layout"}
                  onClick={() => void handleOutlookDraft()}
                >
                  <Mail size={16} /> {customerOutlookBusy
                    ? "Verzenden..."
                    : customerIntakeSent
                      ? "Klantformulier verstuurd"
                      : "Direct verzenden via Outlook"}
                </button>
              </article>

              <DealImplementationDetails key={implementation.id} implementation={implementation}
                canEdit={canManageImplementation || role === "consultant"} canAssign={canManageImplementation} userId={user?.id ?? ""}
                onSaved={patch => setImplementation(current => current ? { ...current, ...patch } : current)} />

              <article className="implementation-communication-card">
                <div className="implementation-communication-icon"><Mail size={22} /></div>
                <div className="implementation-communication-copy">
                  <span>Nieuwe klantmail</span>
                  <strong>{newCustomerMailReady ? "Klaar om te maken" : "Nog niet compleet"}</strong>
                  <p>
                    {newCustomerMailReady
                      ? "Aan martijn@troublefree.nl, met de overige gebruikers in CC."
                      : `Nog nodig: ${newCustomerMailMissingFields.join(", ")}.`}
                  </p>
                </div>
                <button
                  type="button"
                  className="primary-button"
                  disabled={!canManageImplementation || !newCustomerMailReady || newCustomerOutlookBusy}
                  title={newCustomerMailReady
                    ? "Maak de interne nieuwe klantmail in Outlook"
                    : `Nog nodig: ${newCustomerMailMissingFields.join(", ")}`}
                  onClick={() => void handleNewCustomerOutlookDraft()}
                >
                  <Mail size={16} /> {newCustomerOutlookBusy ? "Verzenden..." : "Direct verzenden via Outlook"}
                </button>
              </article>

              <article className="implementation-communication-card implementation-order-card">
                <div className="implementation-communication-icon"><ClipboardCheck size={22} /></div>
                <div className="implementation-communication-copy">
                  <span>Implementatieorders</span>
                  <strong>
                    {implementation.smart_trade_order_id
                      ? `Smart Trade-verkooporders ${implementation.smart_trade_order_id}`
                      : customerIntakeRelationId
                        ? `Relatie ${customerIntakeRelationId}`
                        : "Order wordt voorbereid"}
                  </strong>
                  <p>
                    {implementation.smart_trade_order_id
                      ? "De implementatieorders zijn verwerkt in Smart Trade."
                      : customerIntakeRelationId
                        ? "Controleer per module het bedrag en de reiskosten voordat de verkooporders worden aangemaakt."
                        : "Koppel of verwerk eerst de Smart Trade-relatie via het klantformulier."}
                  </p>
                </div>
                {implementation.smart_trade_order_id ? (
                  <StatusPill tone="success">Verwerkt</StatusPill>
                ) : (
                  <div className="implementation-order-actions">
                    <button
                      type="button"
                      className="secondary-button"
                      disabled={!canManageImplementation || !customerIntakeRelationId || implementationOrdersPending || createdImplementationOrders.length > 0 || Boolean(implementationOrderBusy)}
                      onClick={() => void handleImplementationOrder("preview")}
                    >
                      {implementationOrderBusy === "preview"
                        ? <LoaderCircle className="implementation-dns-spinner" size={16} />
                        : <ClipboardCheck size={16} />}
                      {implementationOrderBusy === "preview" ? "Controleren..." : "Order controleren"}
                    </button>
                    <button
                      type="button"
                      className="primary-button"
                      disabled={!canManageImplementation || !implementationOrderPreview || implementationOrdersPending || createdImplementationOrders.length > 0 || Boolean(implementationOrderBusy)}
                      title={implementationOrderPreview
                        ? "Maak de gecontroleerde order live aan in Smart Trade"
                        : "Controleer de order eerst"}
                      onClick={() => void handleImplementationOrder("create")}
                    >
                      {implementationOrderBusy === "create"
                        ? <LoaderCircle className="implementation-dns-spinner" size={16} />
                        : <ClipboardCheck size={16} />}
                      {implementationOrderBusy === "create" ? "Aanmaken..." : "Aanmaken in Smart Trade"}
                    </button>
                  </div>
                )}
                {implementationOrderPreview?.orders ? <ImplementationOrderPreview orders={implementationOrderPreview.orders} /> : null}
                {createdImplementationOrders.length > 0 || implementationOrdersPending ? <CreatedImplementationOrders orders={createdImplementationOrders} pending={implementationOrdersPending} /> : null}
                {implementationOrderMessage ? (
                  <div className={`implementation-order-message ${implementationOrderMessageTone}`}>
                    {implementationOrderMessage}
                  </div>
                ) : null}
              </article>

              <article className="implementation-communication-card implementation-ticket-card">
                <div className="implementation-communication-icon"><ClipboardCheck size={22} /></div>
                <div className="implementation-communication-copy">
                  <span>Implementatie ticket</span>
                  <strong>{implementationTicketId ? `Ticket ${implementationTicketId}` : "Consultancy"}</strong>
                  <p>Maak het ticket aan voor team Smart Trade Consultancy. Selecteer de medewerker daarna in Troublefree.</p>
                  {implementationTicketId ? <div>
                    <p>{ticketHours ? `Gewerkt: ${ticketHours.workedHours.toLocaleString("nl-NL", { maximumFractionDigits: 2 })} uur · ${ticketHours.workedDays.toLocaleString("nl-NL", { maximumFractionDigits: 2 })} dagen (${ticketHours.hoursPerDay} uur per dag, inclusief subtickets)` : ticketHoursError || "Gewerkte uren laden..."}</p>
                    <button type="button" className="secondary-button" onClick={() => setTicketHoursRefresh(value => value + 1)}>Uren vernieuwen</button>
                  </div> : null}
                  {!implementationTicketId ? <label className="input-wrap">
                    <span className="input-label">Billing order (verkooporder)</span>
                    <select className="input" value={ticketBillingOrder} disabled={!canManageImplementation || implementationTicketBusy} onChange={event => setTicketBillingOrder(event.target.value)}>
                      <option value="">{ticketBillingOrders.length ? "Selecteer de verkooporder" : "Maak eerst de implementatieorder aan"}</option>
                      {ticketBillingOrders.map(order => <option key={order.orderId} value={order.orderId}>{order.orderId} — {order.reference}</option>)}
                    </select>
                  </label> : null}
                  {canManageImplementation && implementationTicketLoaded && !implementationTicketId ? ticketEmployeeRequired ? (
                    <TicketEmployeeSelect employees={ticketEmployees} value={ticketEmployee}
                      disabled={implementationTicketBusy || !implementationTicketLoaded} onChange={setTicketEmployee} />
                  ) : <p>Er is nog geen implementatieconsultant toegewezen. Het ticket wordt zonder medewerker aangemaakt.</p> : null}
                  <div className="implementation-ticket-actions">
                  {canManageImplementation ? (
                    <>
                      <label>
                        <span className="input-label">Ticket-ID</span>
                        <input className="input" type="text" inputMode="numeric" pattern="[0-9]+" placeholder="Bijvoorbeeld 12345"
                          value={existingImplementationTicketId} onChange={event => setExistingImplementationTicketId(event.target.value)}
                          disabled={!canManageImplementation || implementationTicketBusy || !implementationTicketLoaded || implementationTicketPending} />
                      </label>
                      <button type="button" className="secondary-button" onClick={() => void handleImplementationTicket("link")}
                        disabled={!canManageImplementation || implementationTicketBusy || !implementationTicketLoaded || implementationTicketPending || !/^[0-9]+$/.test(existingImplementationTicketId.trim())}>
                        {implementationTicketId ? "Ticketkoppeling wijzigen" : "Bestaand ticket koppelen"}
                      </button>
                    </>
                  ) : null}
                {implementationTicketId && canManageImplementation ? (
                  <button type="button" className="secondary-button" disabled={implementationTicketBusy || !implementationTicketLoaded || implementationTicketPending}
                    onClick={() => void handleImplementationTicket("unlink")}>Ticket ontkoppelen</button>
                ) : null}
                {implementationTicketPending && canManageImplementation ? (
                  <button type="button" className="secondary-button" disabled={implementationTicketBusy || !ticketBillingOrder || !ticketEmployeeReady}
                    onClick={() => void handleImplementationTicket("retry")}>Ticket opnieuw aanmaken</button>
                ) : null}
                <button type="button" className="primary-button"
                  disabled={!ticketBillingOrder || !ticketEmployeeReady || !canManageImplementation || !customerIntakeRelationId || !implementationTicketLoaded || implementationTicketPending || implementationTicketBusy || Boolean(implementationTicketId)}
                  onClick={() => void handleImplementationTicket()}>
                  <ClipboardCheck size={16} /> {implementationTicketBusy ? "Aanmaken..." : implementationTicketId ? "Ticket gekoppeld" : "Implementatie ticket aanmaken"}
                </button>
                  </div>
                  {implementationTicketMessage ? <p role="status">{implementationTicketMessage}</p> : null}
                </div>

              </article>
            </div>
          </section>
        ) : null}

        {!implementation ? <DealFulfillmentPanel isUpselling={isAssetsExpansionDeal} dealId={dealId} accepted={Boolean(acceptedAt)} amount={implementationTotal} hasMiscellaneousLines={getMiscellaneousOrderLines({ assetsExpansion }).length > 0} canOrder={canManageImplementation} administrationName={assetOverview?.administrationName} startDate={assetOverview?.plannedGoLiveDate} onSaved={()=>void refreshDealAssets()} /> : null}
        {(
          <section className="card panel customer-intake-panel">
            <div className="top-row customer-intake-heading">
              <div>
                <h2 className="headline">Assets aanmaken</h2>
                <div className="subtext">
                  Maak de afgenomen licentie, gebruikers, modules, klantportaal en Smart Connect live aan in Smart Trade.
                </div>
              </div>
              <StatusPill tone={assetsComplete
                ? "success"
                : assetsPending
                  ? "warning"
                  : "neutral"}
              >
                {assetsComplete
                  ? "Aangemaakt"
                  : assetsPending
                    ? "In verwerking"
                    : "Nog niet aangemaakt"}
              </StatusPill>
            </div>

            <div className="customer-intake-controls">
              <div className="customer-intake-fields">
                {assetOverview?.licenseSync ? (
                  <div role="status" className="soft-card">
                    <strong>Gebruikers in admintool: {assetOverview.licenseSync.status === "synced" ? "verhoogd" : assetOverview.licenseSync.status === "pending" ? "in wachtrij" : "controle nodig"}</strong>
                    <p>{assetOverview.licenseSync.administration ? `${assetOverview.licenseSync.administration}: ` : ""}
                      +{assetOverview.licenseSync.quantity} gewone gebruikers
                      {assetOverview.licenseSync.target !== undefined ? ` (${assetOverview.licenseSync.previous} → ${assetOverview.licenseSync.target})` : ""}.
                      {" "}{assetOverview.licenseSync.message || "Wordt automatisch verwerkt na akkoord."}
                    </p>
                  </div>
                ) : null}
                <div className="customer-intake-summary asset-creation-summary">
                  <div>
                    <span>Relatie-ID</span>
                    <strong>{assetOverview?.relationId ?? (customerIntakeRelationId || "-")}</strong>
                  </div>
                  <div>
                    <span>Administratienaam</span>
                    <strong>{assetOverview?.administrationName || "-"}</strong>
                  </div>
                  <div>
                    <span>Startdatum assets</span>
                    <strong>{assetOverview?.plannedGoLiveDate
                      ? new Intl.DateTimeFormat("nl-NL", { dateStyle: "long" }).format(new Date(assetOverview.plannedGoLiveDate))
                      : "-"}</strong>
                  </div>
                </div>
              </div>

              <div className="customer-intake-actions">
                <button
                  type="button"
                  className="secondary-button"
                  disabled={assetCreationBusy}
                  onClick={() => void refreshDealAssets()}
                >
                  <RefreshCw size={16} /> Vernieuwen
                </button>
                <button
                  type="button"
                  className="primary-button asset-creation-button"
                  aria-busy={assetCreationBusy}
                  disabled={assetCreationBusy || !assetOverview?.ready || assetsPending || (assetOverview.missingCount === 0 && !assetOverview.packageSwitch) || assetsComplete}
                  onClick={() => void handleCreateAssets()}
                >
                  <Boxes size={16} />
                  {assetCreationBusy
                    ? "Assets aanmaken..."
                    : assetsComplete
                      ? "Assets aangemaakt"
                      : assetOverview?.packageSwitch ? "Pakketwissel verwerken" : "Assets aanmaken"}
                </button>
              </div>
            </div>

            {assetOverview?.packageSwitch ? (
              <div className="customer-intake-sync-message">
                Pakketwissel {assetOverview.packageSwitch.from} naar {assetOverview.packageSwitch.to}: {assetOverview.packageSwitch.sourceCount} bestaande assets
                {" "}{assetOverview.packageSwitch.completed ? "beëindigd" : "beëindigen"} per {new Intl.DateTimeFormat("nl-NL", { dateStyle: "long" }).format(new Date(assetOverview.packageSwitch.endDate))}.
                {" "}De vervangende assets starten op de ingestelde startdatum.
                {!assetOverview.packageSwitch.completed && assetOverview.missingCount === 0 ? " Rond de pakketwissel af om de einddatums te bevestigen." : ""}
              </div>
            ) : null}
            {assetOverview?.prerequisiteErrors.map((error) => (
              <div className="customer-intake-sync-message error" key={error}>{error}</div>
            ))}
            {assetOverview?.warnings.map((warning) => (
              <div className="customer-intake-sync-message" key={warning}>{warning}</div>
            ))}
            {assetOverview?.items.length ? (
              <div className="summary-list">
                {assetOverview.items.map((item) => (
                  <div key={item.key}>
                    <span>{item.name}</span>
                    <strong>
                      {item.status === "created"
                        ? `Asset ${item.smartTradeAssetId}`
                        : item.status === "pending"
                          ? "In verwerking"
                          : "Klaar om aan te maken"}
                    </strong>
                  </div>
                ))}
              </div>
            ) : null}
            {assetCreationStatus ? <div className="save-status">{assetCreationStatus}</div> : null}
          </section>
        )}
        </fieldset>
      </div>
    </div>
  );
}
