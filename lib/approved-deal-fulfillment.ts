import { getServiceClient } from "@/lib/admin-api";
import { deliverPendingApprovalNotifications } from "@/lib/deal-approval-notification";
import { snapshotHashFromDeal } from "@/lib/deal-approval-server";
import type { DealFulfillmentStatus } from "@/lib/deal-fulfillment-queue";
import { getDealRelationId } from "@/lib/deal-relation";
import { getImplementationModuleOrders, getImplementationOrderBreakdown, getMiscellaneousOrderLines } from "@/lib/implementation-order";
import { createImplementationOrderBatch, linkImplementationOrderProject, type CreatedModuleOrder } from "@/lib/implementation-order-batch";
import { createImplementationTicket, readImplementationTicket } from "@/lib/implementation-ticket-creation";
import { createId, query } from "@/lib/local-db";
import { readStoredPricingConfig } from "@/lib/price-settings-storage";
import { PROTECTED_ADMIN_EMAILS } from "@/lib/protected-admin";
import { isAssetQuoteLayout } from "@/lib/quote-layouts";

type Job = { dealId: string; actorId: string; approvalId: string; tokenVersion: number; acceptedAt: string; snapshotHash: string };
type Deal = Parameters<typeof snapshotHashFromDeal>[0] & {
  calculator_inputs: { quoteLayout?: unknown } | null;
  smart_trade_relation_id: number | null;
  employee_relation_id: number | null;
  has_implementation_or_intake: boolean;
  assigned_consultant_id: string | null;
  consultant_employee_relation_id: number | null;
};
type Implementation = { id: string; smart_trade_order_id: string | null; smart_trade_order_pending_at: string | null };
type OrderBatch = { status?: string; orders?: CreatedModuleOrder[]; orderId?: string | null; relationId?: number };

const waiting = (message: string, orders: CreatedModuleOrder[] = []): DealFulfillmentStatus => ({
  status: "waiting", message, orderIds: orders.map(order => order.orderId),
});

async function finishTicket(orders: CreatedModuleOrder[], ticketId: string, billingOrderId?: string) {
  const orderIds = orders.map(order => order.orderId);
  if (billingOrderId) {
    try {
      if (!orderIds.includes(billingOrderId)) throw new Error("De kostenorder hoort niet bij deze offerte.");
      await linkImplementationOrderProject(billingOrderId, ticketId);
    } catch (error) {
      console.error("Project op verkooporder niet bevestigd:", error);
      return {
        ...waiting(`Het ticket is aangemaakt. Controleer het veld Project op verkooporder ${billingOrderId}.`, orders),
        ticketId,
      };
    }
  }
  return { status: "done", orderIds, ticketId } as const;
}

async function loadApprovedDeal(job: Job) {
  const { rows } = await query<Deal>(
    `select d.*, coalesce(
        (select employee_relation_id from public.profiles where id = $3 and employee_relation_id > 0),
        (select employee_relation_id from public.profiles where id = d.user_id and employee_relation_id > 0),
        (select employee_relation_id from public.profiles where lower(email) = $4 and employee_relation_id > 0 limit 1)
      ) as employee_relation_id,
      (i.id is not null or exists (select 1 from public.customer_intakes where deal_id=d.id)) as has_implementation_or_intake,
      i.assigned_consultant_id, consultant.employee_relation_id as consultant_employee_relation_id
     from public.deals d join public.deal_approvals a on a.deal_id=d.id
     left join public.implementations i on i.deal_id=d.id
     left join public.profiles consultant on consultant.id=i.assigned_consultant_id
     where d.id=$1 and date_trunc('milliseconds', d.accepted_at)=$2::timestamptz
       and a.id=$5 and a.token_version=$6 and a.status='accepted' and a.snapshot_hash=$7
       and date_trunc('milliseconds', a.accepted_at)=$2::timestamptz`,
    [job.dealId, job.acceptedAt, job.actorId, PROTECTED_ADMIN_EMAILS[0], job.approvalId, job.tokenVersion, job.snapshotHash],
  );
  const deal = rows[0];
  return deal && snapshotHashFromDeal(deal) === job.snapshotHash ? deal : null;
}

async function fulfill(job: Job): Promise<DealFulfillmentStatus> {
  const stale = { status: "stale", message: "De offerte is na akkoord gewijzigd. Vraag een nieuw akkoord aan." } as const;
  const deal = await loadApprovedDeal(job);
  if (!deal) return stale;
  const orderKey = `deal-order:${deal.id}`;
  const [implementations, batches] = await Promise.all([
    query<Implementation>("select id,smart_trade_order_id,smart_trade_order_pending_at from public.implementations where deal_id=$1 limit 1", [deal.id]),
    query<{ payload: OrderBatch; updated_at: string }>("select payload,updated_at from public.app_settings where key=$1", [orderKey]),
  ]);
  const implementation = implementations.rows[0];
  const savedBatch = batches.rows[0];
  const batch = savedBatch?.payload;
  if (batch?.status === "pending" || (!batch && implementation?.smart_trade_order_pending_at)) {
    return waiting("Controleer de eerdere orderpoging in Smart Trade.", batch?.orders);
  }
  const relation = getDealRelationId(deal);
  const legacyOrderIds = (batch?.orderId || implementation?.smart_trade_order_id || "").split(",").map(value => value.trim()).filter(Boolean);
  let orders = batch?.orders?.length ? batch.orders : legacyOrderIds.map(orderId => ({ orderId, reference: "" }));
  const linked = await readImplementationTicket(deal.id, implementation?.id);
  if (!orders.length) {
    const breakdown = getImplementationOrderBreakdown(deal);
    if (breakdown.totalAmount <= 0 && !getMiscellaneousOrderLines(deal.calculator_inputs).length) {
      return { status: "skipped", message: "Deze offerte heeft geen verkooporder voor eenmalige kosten. Het implementatieticket vereist een verkooporder." };
    }
    if (!relation) return waiting("Wacht op de gekoppelde klantrelatie in Smart Trade.");
    const employee = Number(deal.employee_relation_id);
    if (!Number.isSafeInteger(employee) || employee <= 0) return waiting("Vul het medewerker relatie-ID in bij Admin.");
    if (breakdown.travelAmount > 0 && (!breakdown.travelArticleId || breakdown.travelPricePerUnit <= 0 || breakdown.travelQuantity <= 0)) {
      return waiting("Controleer de reiskostenregio en de reiskosten in de offerte.");
    }
    const { pricingConfig } = await readStoredPricingConfig(getServiceClient());
    let orderLines;
    try {
      orderLines = getImplementationModuleOrders(deal, pricingConfig.modules, pricingConfig.packages, pricingConfig.implementationDayRate);
    } catch (error) {
      return waiting(error instanceof Error ? error.message : "Controleer de orderregels in de offerte.");
    }
    const current = await loadApprovedDeal(job);
    if (!current) return stale;
    if (getDealRelationId(current) !== relation) return waiting("De klantrelatie is gewijzigd. De verwerking wordt hervat met de actuele koppeling.");
    try {
      orders = await createImplementationOrderBatch(orderKey, orderLines.map(order => ({
        debtor: relation, invoiceRelation: relation, employee, deliveryMethod: 2, shouldCondseHeader: true,
        reference: order.reference, commentAboveLines: "", lines: order.lines,
      })), job.actorId);
    } catch (error) {
      console.error("Automatische verkooporder niet bevestigd:", error);
      return waiting("De orderaanmaak is nog niet bevestigd. Controleer de orderstatus in Smart Trade.");
    }
  }

  const orderIds = orders.map(order => order.orderId);
  if (batch?.relationId && batch.relationId !== relation) {
    return waiting("De klantrelatie is gewijzigd. Controleer de verkooporder voordat het ticket wordt aangemaakt.", orders);
  }
  await query(
    `update public.implementations set smart_trade_order_id=$2,
       smart_trade_order_created_at=coalesce($3::timestamptz,now()), smart_trade_order_pending_at=null,
       progress=coalesce(progress,'{}'::jsonb) || jsonb_build_object('implementationOrder',true), updated_at=now()
     where deal_id=$1 and smart_trade_order_id is null`,
    [deal.id, orderIds.join(", "), savedBatch?.updated_at ?? null],
  );
  if (linked.ticket?.ticketId) {
    const billingOrderId = linked.ticket.orderId ?? linked.ticket.billingOrder?.toString();
    return finishTicket(orders, linked.ticket.ticketId, billingOrderId);
  }
  if (linked.ticket) return waiting("Controleer de eerdere ticketpoging in Troublefree.", orders);
  if (!relation) return waiting("Wacht op de gekoppelde klantrelatie in Smart Trade.", orders);
  const billingOrder = orders.find(order => /^[1-9][0-9]*$/.test(order.orderId) && Number.isSafeInteger(Number(order.orderId)));
  if (!billingOrder) return waiting("Er is geen geldig verkoopordernummer voor het implementatieticket.", orders);
  const current = await loadApprovedDeal(job);
  if (!current) return { ...stale, orderIds };
  if (getDealRelationId(current) !== relation) return waiting("De klantrelatie is gewijzigd. Controleer de verkooporder voordat het ticket wordt aangemaakt.", orders);
  let ticketEmployee: number | null | undefined = current.employee_relation_id;
  if (current.has_implementation_or_intake && !isAssetQuoteLayout(current.calculator_inputs?.quoteLayout)) {
    ticketEmployee = current.assigned_consultant_id ? current.consultant_employee_relation_id : undefined;
  }
  try {
    const ticket = await createImplementationTicket({
      key: linked.key, dealId: deal.id, actorId: job.actorId, relation, employee: ticketEmployee, orderId: Number(billingOrder.orderId),
      orderReference: billingOrder.reference, packageName: deal.package_name,
    });
    if ("error" in ticket) return waiting(ticket.error, orders);
    return finishTicket(orders, ticket.ticketId, ticket.orderId);
  } catch (error) {
    console.error("Automatisch implementatieticket niet bevestigd:", error);
    return waiting("De ticketaanmaak is nog niet bevestigd. Controleer de ticketstatus in Troublefree.", orders);
  }
}

export async function processApprovedDeals(filter?: { approvalId?: string; dealId?: string }) {
  const attempt = createId();
  const { rows } = await query<{ key: string; payload: Job }>(
    `with queued as (
       select key from public.app_settings
       where key like 'deal-fulfillment:%' and ($1::text is null or payload->>'approvalId' = $1)
         and ($3::text is null or payload->>'dealId' = $3)
         and (payload->>'status' = 'queued'
           or (payload->>'status' = 'waiting' and updated_at < now() - interval '5 minutes')
           or (payload->>'status' = 'processing' and updated_at < now() - interval '15 minutes'))
       order by updated_at limit 1 for update skip locked
     )
     update public.app_settings s
     set payload=s.payload || jsonb_build_object('status','processing','attempt',$2::text),updated_at=now()
     from queued where s.key=queued.key returning s.key,s.payload`,
    [filter?.approvalId ?? null, attempt, filter?.dealId ?? null],
  );
  const job = rows[0];
  if (!job) return;
  const result = await fulfill(job.payload).catch(error => {
    console.error("Automatische verwerking van goedgekeurde offerte mislukt:", error);
    return waiting("Verwerking is uitgesteld. Sales probeert het opnieuw.");
  });
  const saved = await query(
    `update public.app_settings set payload=(payload - 'attempt' - 'message' - 'orderIds') || $2::jsonb,updated_at=now()
     where key=$1 and payload->>'attempt'=$3 returning key`,
    [job.key, JSON.stringify(result), attempt],
  );
  if (saved.rows.length && (result.status === "done" || result.status === "skipped")) {
    const planningKey = `deal-approval-notification:planning:${job.payload.approvalId}:${job.payload.tokenVersion}`;
    await deliverPendingApprovalNotifications(planningKey).catch(() => console.error("Planningsmail blijft in de wachtrij."));
  }
}
