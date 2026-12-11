import { getImplementationTicketName } from "@/lib/implementation-ticket-name";
import { NextResponse } from "next/server";
import { requireLocalUser } from "@/lib/local-auth";
import { executeLocalTableQuery } from "@/lib/local-table";
import { query } from "@/lib/local-db";
import { isProtectedAdminEmail } from "@/lib/protected-admin";
import { getDealRelationId } from "@/lib/deal-relation";
import { fetchWithSmartTradeTimeout, getSmartTradePullHeaders } from "@/lib/smart-trade-pull-test";
import type { CreatedModuleOrder } from "@/lib/implementation-order-batch";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
const positiveId = (value: unknown) => (typeof value === "number" || typeof value === "string" && /^[1-9][0-9]*$/.test(value)) && Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : null;
type Context = { params: Promise<{ dealId: string }> };
type Ticket = { ticketId?: string; orderId?: string; attemptedAt?: string };
async function load(request: Request, context: Context, write: boolean) {
  const actor = await requireLocalUser(request);
  if (!actor.ok) return { error: json({ error: "Niet ingelogd." }, 401) };
  if (write && !isProtectedAdminEmail(actor.user.email)) return { error: json({ error: "Geen rechten om implementatietickets aan te maken." }, 403) };
  const { dealId } = await context.params;
  const access = await executeLocalTableQuery({ table: "deals", action: "select", select: "id,accepted_at,package_name,smart_trade_relation_id,calculator_inputs", filters: [{ column: "id", op: "eq", value: dealId }], maybeSingle: true }, { user: actor.user, profile: actor.profile });
  const deal = access.data as { id: string; package_name?: string | null; accepted_at: string | null; smart_trade_relation_id: number | null; calculator_inputs: { quoteLayout?: string } | null } | null;
  if (!deal) return { error: json({ error: "Deal niet toegankelijk." }, 404) };
  if (deal.calculator_inputs?.quoteLayout !== "assets-expansion" && deal.calculator_inputs?.quoteLayout !== "miscellaneous") return { error: json({ error: "Dit ticket is alleen bedoeld voor upselling vanuit Assets." }, 409) };
  const key = `deal-ticket:${deal.id}`;
  const saved = await query<{ key: string; payload: Ticket & { status?: string; orders?: CreatedModuleOrder[] } }>("select key,payload from public.app_settings where key = any($1::text[])", [[key, `deal-order:${deal.id}`]]);
  const ticket = saved.rows.find(row => row.key === key)?.payload;
  const batch = saved.rows.find(row => row.key === `deal-order:${deal.id}`)?.payload;
  const orders = batch?.status === "pending" ? [] : batch?.orders?.length ? batch.orders : batch?.orderId && positiveId(batch.orderId) ? [{ orderId: batch.orderId, reference: "Implementatie" }] : [];
  return { actor, deal, key, ticket, orders };
}

export async function GET(request: Request, context: Context) {
  try {
    const state = await load(request, context, false);
    if (state.error) return state.error;
    return json({ ticketId: state.ticket?.ticketId ?? null, orderId: state.ticket?.orderId ?? null, pending: Boolean(state.ticket && !state.ticket.ticketId), orders: state.orders, relationId: getDealRelationId(state.deal!) });
  } catch { return json({ error: "Implementatieticket laden mislukt." }, 500); }
}

export async function POST(request: Request, context: Context) {
  try {
    const state = await load(request, context, true);
    if (state.error) return state.error;
    const { deal, key, ticket, orders, actor } = state;
    if (ticket?.ticketId) return json({ ticketId: ticket.ticketId, alreadyCreated: true });
    const input = await request.json().catch(() => null);
    if (ticket && (input?.retryConfirmed !== true || !ticket.attemptedAt || !Number.isFinite(Date.parse(ticket.attemptedAt)) || Date.now() - Date.parse(ticket.attemptedAt) < 300_000)) return json({ error: "Controleer eerst in Troublefree of het ticket bestaat. Opnieuw proberen kan na vijf minuten en alleen na bevestiging." }, 409);
    if (!deal!.accepted_at) return json({ error: "De klant moet eerst akkoord geven." }, 409);
    const relation = positiveId(getDealRelationId(deal!));
    if (!relation) return json({ error: "Koppel eerst de klantrelatie aan deze deal." }, 400);
    const orderId = positiveId(input?.orderId);
    if (!orderId || !orders!.some(order => positiveId(order.orderId) === orderId)) return json({ error: "Maak eerst de verkooporders van deze deal aan en selecteer de kostenorder." }, 400);
    const ticketName = getImplementationTicketName(orders!.find(order => Number(order.orderId) === orderId)?.reference, deal!.package_name);
    const headers = getSmartTradePullHeaders("live", { "content-type": "application/json" });
    const claimPayload = JSON.stringify({ status: "pending", orderId: String(orderId), createdBy: actor!.user.id, attemptedAt: new Date().toISOString(), ...(ticket ? { previousAttempt: ticket } : {}) });
    const claim = ticket
      ? await query("update public.app_settings set payload=$2::jsonb,updated_at=now() where key=$1 and payload=$3::jsonb returning key", [key, claimPayload, JSON.stringify(ticket)])
      : await query("insert into public.app_settings (key,payload) values ($1,$2::jsonb) on conflict (key) do nothing returning key", [key, claimPayload]);
    if (!claim.rows.length) return json({ error: "Dit ticket wordt al aangemaakt. Vernieuw de status." }, 409);
    // IDs verified against the live Troublefree label and work-type configuration.
    const response = await fetchWithSmartTradeTimeout("https://my.troublefree.nl/v3/api/ticketing/tickets", headers, "live", {
      method: "POST", body: JSON.stringify({ name: ticketName, description: "Consultancy", priority: 2, primaryLabel: 100, labels: [99, 100], relation, defaultWorkType: 17, billingOrder: orderId, mainTask: { name: "Consultancy", assignedTo: { team: 100 } } }),
    });
    const body = await response.json().catch(() => null);
    if (!response.ok) {
      if (response.status >= 400 && response.status < 500 && response.status !== 408) await query("delete from public.app_settings where key=$1", [key]);
      return json({ error: `Ticket aanmaken mislukt (status ${response.status}). Controleer Troublefree.` }, 502);
    }
    const ticketId = positiveId(body?.data?.id ?? body?.id ?? body?.data);
    if (!ticketId) return json({ error: "Geen herkenbaar ticketnummer ontvangen. Controleer Troublefree voordat je opnieuw probeert." }, 502);
    await query("update public.app_settings set payload=$2::jsonb,updated_at=now() where key=$1", [key, JSON.stringify({ ticketId: String(ticketId), orderId: String(orderId), createdBy: actor!.user.id, createdAt: new Date().toISOString() })]);
    return json({ ticketId: String(ticketId), orderId: String(orderId) }, 201);
  } catch { return json({ error: "Ticketaanmaak kon niet worden bevestigd. Controleer eerst Troublefree voordat je opnieuw probeert." }, 502); }
}

export async function PUT(request: Request, context: Context) {
  try {
    const state = await load(request, context, true);
    if (state.error) return state.error;
    const input = await request.json().catch(() => null);
    const ticketId = positiveId(typeof input?.ticketId === "string" ? input.ticketId.trim() : input?.ticketId);
    if (!ticketId) return json({ error: "Vul een geldig numeriek ticketnummer in." }, 400);
    // Use the creation claim so manual linking cannot overwrite an existing or pending ticket.
    await query("insert into public.app_settings (key,payload) values ($1,$2::jsonb) on conflict (key) do nothing", [state.key, JSON.stringify({
      ticketId: String(ticketId), source: "manual", linkedBy: state.actor!.user.id, linkedAt: new Date().toISOString(),
    })]);
    const saved = await query<{ payload: Ticket }>("select payload from public.app_settings where key=$1", [state.key]);
    if (saved.rows[0]?.payload.ticketId !== String(ticketId)) return json({ error: "Er is al een ticket gekoppeld of een ticketaanmaak bezig. Vernieuw eerst de status." }, 409);
    return json({ ticketId: String(ticketId), orderId: saved.rows[0].payload.orderId ?? null, pending: false });
  } catch { return json({ error: "Bestaand implementatieticket koppelen mislukt." }, 500); }
}

export async function DELETE(request: Request, context: Context) {
  try {
    const access = await load(request, context, true);
    if (access.error) return access.error;
    const body = await request.json().catch(() => null);
    const expected = typeof body?.expectedTicketId === "string" && /^[1-9][0-9]*$/.test(body.expectedTicketId) ? positiveId(body.expectedTicketId) : null;
    if (!expected) return json({ error: "Het huidige ticket-ID ontbreekt of is ongeldig." }, 400);
    // Compare and remove atomically; pending creations and changed links cannot be removed.
    // Keep an audit copy without touching the actual Troublefree ticket or the order.
    const result = await query(`with removed as (
      delete from public.app_settings where key=$1 and payload->>'ticketId'=$2 returning payload
    ) insert into public.app_settings (key,payload)
      select $3, payload || $4::jsonb from removed returning key`, [
      access.key, String(expected), `${access.key}:unlinked:${crypto.randomUUID()}`,
      JSON.stringify({ unlinkedBy: access.actor!.user.id, unlinkedAt: new Date().toISOString() }),
    ]);
    if (!result.rows.length) return json({ error: "De ticketkoppeling is gewijzigd of er is geen gekoppeld ticket. Vernieuw eerst de status." }, 409);
    return json({ ticketId: null, pending: false });
  } catch { return json({ error: "Ticket ontkoppelen mislukt. Vernieuw de status voordat je opnieuw probeert." }, 500); }
}
