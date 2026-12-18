import type { PoolClient } from "pg";
import { getServiceClient } from "@/lib/admin-api";
import { isMiscellaneousOnly } from "@/lib/asset-expansions";
import { readStoredPricingConfig } from "@/lib/price-settings-storage";
import type { AssetExpansionLine, DealRecord } from "@/lib/supabase";

type Deal = {
  id: string;
  customer_name: string | null;
  quote_title: string | null;
  calculator_inputs: unknown;
  modules: unknown;
};

type Approval = {
  id: string;
  token_version: number;
  accepted_at: Date | string | null;
};

export async function queueDealPlanningNotification(client: PoolClient, deal: Deal, approval: Approval, method?: string) {
  const expansion = (deal.calculator_inputs as DealRecord["calculator_inputs"])?.assetsExpansion;
  if (!Array.isArray(expansion?.lines)) return null;

  const lines: AssetExpansionLine[] = expansion.lines.filter((line) => line && typeof line.group === "string");
  if (!lines.length) return null;
  const miscellaneous = lines.flatMap((line) => (
    line.group === "Diversen" && typeof line.label === "string" && line.label.trim() ? [line.label.trim()] : []
  ));
  const work: string[] = [];

  if (!isMiscellaneousOnly(lines)) {
    const savedModules = Array.isArray(deal.modules) ? deal.modules as NonNullable<DealRecord["modules"]> : [];
    const moduleKeys = new Set([
      ...savedModules.filter((module) => module?.key && (module.qty ?? 1) > 0).map((module) => module.key),
      ...lines.map((line) => line.moduleKey),
    ].filter(Boolean));
    if (!moduleKeys.size) return null;

    const { pricingConfig } = await readStoredPricingConfig(getServiceClient());
    const planningKeys = new Set(pricingConfig.planningModuleKeys);
    for (const moduleConfig of pricingConfig.modules) {
      if (moduleKeys.has(moduleConfig.key) && planningKeys.has(moduleConfig.key)) {
        work.push(moduleConfig.name, ...(moduleConfig.workItems ?? []).map((item) => `  - ${item}`));
      }
    }
    if (!work.length) return null;
  }

  work.push(...miscellaneous.map((label) => `Diversen: ${label}`));
  if (!work.length) return null;

  const key = `deal-approval-notification:planning:${approval.id}:${approval.token_version}`;
  await client.query(
    "insert into public.app_settings (key, payload) values ($1, $2::jsonb) on conflict (key) do nothing",
    [key, JSON.stringify({
      status: "pending", method, dealId: deal.id, customerName: deal.customer_name,
      quoteTitle: deal.quote_title, acceptedAt: approval.accepted_at,
      planning: { work, administration: expansion.administrationName },
    })],
  );
  return key;
}
