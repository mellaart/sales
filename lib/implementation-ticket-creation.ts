import { getImplementationTicketName } from "@/lib/implementation-ticket-name";
import { DEVELOPMENT_ARTICLE_ID, getMiscellaneousOrderLines } from "@/lib/implementation-order";
import type { CreatedModuleOrder, ModuleOrderPayload } from "@/lib/implementation-order-batch";
import { query } from "@/lib/local-db";
import { fetchWithSmartTradeTimeout, getSmartTradePullHeaders } from "@/lib/smart-trade-pull-test";

export type ImplementationTicket = {
  ticketId?: string;
  orderId?: string;
  billingOrder?: number;
  attemptedAt?: string;
};

export type TicketEmployee = { id: number; name: string };

export async function listTicketEmployees() {
  const { rows } = await query<TicketEmployee>(
    `select employee_relation_id as id,
            coalesce(min(nullif(trim(full_name), '')), min(nullif(email, '')), employee_relation_id::text) as name
     from public.profiles where employee_relation_id between 1 and 9007199254740991
     group by employee_relation_id order by name, id`,
  );
  return rows;
}

export async function resolveTicketEmployee(value: unknown) {
  if (typeof value !== "number" && (typeof value !== "string" || !/^[1-9][0-9]*$/.test(value))) return null;
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  const { rows } = await query(
    "select 1 from public.profiles where employee_relation_id = $1 limit 1", [id],
  );
  return rows.length ? id : null;
}

export async function readImplementationTicket(dealId: string, implementationId?: string | null) {
  const dealKey = `deal-ticket:${dealId}`;
  const legacyKey = implementationId ? `implementation-ticket:${implementationId}` : dealKey;
  const { rows } = await query<{ key: string; payload: ImplementationTicket }>(
    "select key,payload from public.app_settings where key = any($1::text[])",
    [[legacyKey, dealKey]],
  );
  const saved = rows.find(row => row.key === legacyKey) ?? rows.find(row => row.key === dealKey);
  return { key: saved?.key ?? dealKey, ticket: saved?.payload };
}

async function getTicketTeam(dealId: string, orderId: number, orderReference?: string) {
  const { rows } = await query<{
    calculator_inputs: unknown;
    batch: {
      orders?: CreatedModuleOrder[];
      requestedOrders?: Array<Pick<ModuleOrderPayload, "reference" | "lines">>;
    } | null;
  }>(`select d.calculator_inputs, s.payload as batch from public.deals d
      left join public.app_settings s on s.key=$2 where d.id=$1`, [dealId, `deal-order:${dealId}`]);
  const deal = rows[0];
  const orders = deal?.batch?.orders ?? [];
  const index = orders.findIndex(order => Number(order.orderId) === orderId);
  const requestedOrder = deal?.batch?.requestedOrders?.[index];
  if (requestedOrder?.lines?.length && requestedOrder.reference === orders[index]?.reference) {
    return requestedOrder.lines.some(line => Number(line.article) === DEVELOPMENT_ARTICLE_ID) ? 1 : 5;
  }

  // Older order records may carry only a reference. Use an unambiguous quoted line.
  const matchingLines = getMiscellaneousOrderLines(deal?.calculator_inputs)
    .filter(line => line.description === orderReference?.trim());
  return matchingLines.length && matchingLines.every(line => line.articleId === DEVELOPMENT_ARTICLE_ID) ? 1 : 5;
}

export async function createImplementationTicket(input: {
  key: string;
  dealId: string;
  actorId: string;
  relation: number;
  employee: number | null | undefined;
  orderId: number;
  orderReference?: string;
  packageName?: string | null;
  previousAttempt?: ImplementationTicket;
}): Promise<{ error: string; status: number } | { ticketId: string; orderId: string; billingOrder: number }> {
  const { key, actorId, relation, employee, orderId, previousAttempt } = input;
  if (employee !== undefined && (employee === null || !Number.isSafeInteger(employee) || employee <= 0)) {
    return { error: "Selecteer een medewerker met een medewerker relatie-ID in Admin.", status: 400 };
  }
  const team = await getTicketTeam(input.dealId, orderId, input.orderReference);
  const headers = getSmartTradePullHeaders("live", { "content-type": "application/json" });
  const order = { orderId: String(orderId), billingOrder: orderId };
  const claimPayload = JSON.stringify({
    ...order, status: "pending", createdBy: actorId, attemptedAt: new Date().toISOString(),
    ...(previousAttempt ? { previousAttempt, retryConfirmedBy: actorId } : {}),
  });
  const claim = previousAttempt
    ? await query("update public.app_settings set payload=$2::jsonb,updated_at=now() where key=$1 and payload=$3::jsonb returning key", [key, claimPayload, JSON.stringify(previousAttempt)])
    : await query("insert into public.app_settings (key,payload) values ($1,$2::jsonb) on conflict (key) do nothing returning key", [key, claimPayload]);
  if (!claim.rows.length) return { error: "Dit implementatieticket wordt al aangemaakt. Vernieuw de status.", status: 409 } as const;

  // Keep the claim if Troublefree may have processed the request.
  const response = await fetchWithSmartTradeTimeout("https://my.troublefree.nl/v3/api/ticketing/tickets", headers, "live", {
    method: "POST",
    body: JSON.stringify({
      name: getImplementationTicketName(input.orderReference, input.packageName),
      description: "Consultancy", priority: 2, primaryLabel: 100, labels: [99, 100],
      relation, employee, defaultWorkType: 17, billingOrder: orderId,
      mainTask: { name: "Consultancy", assignedTo: { team } },
    }),
  });
  if (!response.ok) {
    if (response.status >= 400 && response.status < 500 && response.status !== 408) {
      await query("delete from public.app_settings where key=$1 and payload=$2::jsonb", [key, claimPayload]);
    }
    return { error: `Ticket aanmaken mislukt (status ${response.status}). Controleer Troublefree.`, status: 502 } as const;
  }
  const body = await response.json().catch(() => null);
  const ticketId = String(body?.data?.id ?? body?.id ?? body?.data ?? "");
  if (!/^[1-9][0-9]*$/.test(ticketId) || !Number.isSafeInteger(Number(ticketId))) {
    return { error: "Geen herkenbaar ticketnummer ontvangen. Controleer Troublefree voordat je opnieuw probeert.", status: 502 } as const;
  }
  await query("update public.app_settings set payload=$2::jsonb,updated_at=now() where key=$1", [
    key, JSON.stringify({ ...order, ticketId, createdBy: actorId, createdAt: new Date().toISOString() }),
  ]);
  return { ...order, ticketId };
}
