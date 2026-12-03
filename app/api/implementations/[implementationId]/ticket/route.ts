import { getImplementationTicketHours } from "@/lib/implementation-ticket-hours";
import { NextResponse } from "next/server";
import { requireLocalUser } from "@/lib/local-auth";
import { query } from "@/lib/local-db";
import { executeLocalTableQuery } from "@/lib/local-table";
import { isProtectedAdminEmail } from "@/lib/protected-admin";
import { fetchWithSmartTradeTimeout, getSmartTradePullHeaders } from "@/lib/smart-trade-pull-test";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
const positiveId = (value: unknown) => {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
};

type TicketImplementation = { id: string; deal_id: string; assigned_consultant_id?: string | null; smart_trade_order_id?: string | null; smart_trade_order_pending_at?: string | null };
async function billingOrders(implementation: TicketImplementation) {
  const { rows } = await query<{ payload: { status?: string; orders?: Array<{ orderId: string; reference: string }>; orderId?: string } }>("select payload from public.app_settings where key=$1", [`deal-order:${implementation.deal_id}`]);
  const batch = rows[0]?.payload;
  if (batch?.status === "pending" || (!batch && implementation.smart_trade_order_pending_at)) return [];
  const orders = batch?.orders?.length ? batch.orders : (batch?.orderId || implementation.smart_trade_order_id || "").split(",").map(id => ({ orderId: id.trim(), reference: "Implementatie" }));
  return orders.filter(order => /^[1-9][0-9]*$/.test(order.orderId) && positiveId(order.orderId));
}

export async function POST(request: Request, context: { params: Promise<{ implementationId: string }> }) {
  try {
    const actor = await requireLocalUser(request);
    if (!actor.ok) return json({ error: "Niet ingelogd." }, 401);
    if (!isProtectedAdminEmail(actor.user.email)) return json({ error: "Je hebt geen rechten om het implementatieticket aan te maken." }, 403);
    const { implementationId } = await context.params;
    const access = await executeLocalTableQuery({
      table: "implementations", action: "select", select: "id,deal_id,assigned_consultant_id,smart_trade_order_id,smart_trade_order_pending_at",
      filters: [{ column: "id", op: "eq", value: implementationId }], maybeSingle: true,
    }, { user: actor.user, profile: actor.profile });
    const implementation = access.data as TicketImplementation | null;
    if (!implementation) return json({ error: "Implementatie niet gevonden of niet toegankelijk." }, 404);
    const key = `implementation-ticket:${implementation.id}`;
    const input = await request.json().catch(() => null);
    const existing = await query<{ payload: { ticketId?: string; billingOrder?: number; attemptedAt?: string } }>("select payload from public.app_settings where key = $1", [key]);
    if (existing.rows[0]) {
      const ticketId = existing.rows[0].payload.ticketId;
      if (ticketId) return json({ ticketId, billingOrder: existing.rows[0].payload.billingOrder ?? null, alreadyCreated: true });
      if (input?.retryConfirmed !== true) return json({ error: "Het ticket wordt aangemaakt of de uitkomst is nog onbekend. Controleer eerst in Troublefree of het ticket bestaat voordat je het opnieuw laat aanmaken." }, 409);
    }
    const previousAttempt = existing.rows[0]?.payload;
    if (previousAttempt && (!previousAttempt.attemptedAt || !Number.isFinite(Date.parse(previousAttempt.attemptedAt)) || Date.now() - Date.parse(previousAttempt.attemptedAt) < 300_000)) {
      return json({ error: "Wacht minimaal vijf minuten na de vorige poging en controleer in Troublefree of er geen ticket bestaat." }, 409);
    }
    const { rows } = await query<{ smart_trade_relation_id: number | null }>("select smart_trade_relation_id from public.deals where id = $1", [implementation.deal_id]);
    const relation = positiveId(rows[0]?.smart_trade_relation_id);
    if (!implementation.assigned_consultant_id) return json({ error: "Wijs eerst een implementatieconsultant toe voordat je het ticket aanmaakt." }, 400);
    const consultant = await query<{ employee_relation_id: number | null }>(
      "select employee_relation_id from public.profiles where id = $1", [implementation.assigned_consultant_id],
    );
    const employee = positiveId(consultant.rows[0]?.employee_relation_id);
    if (!relation) return json({ error: "Het relatienummer ontbreekt. Koppel eerst de klantrelatie aan deze deal." }, 400);
    if (!employee) return json({ error: "Vul op de Admin-pagina het medewerker relatie-ID van de toegewezen implementatieconsultant in." }, 400);
    const orders = await billingOrders(implementation);
    const selected = input?.billingOrder ?? (orders.length === 1 ? orders[0].orderId : null);
    const billingOrder = (typeof selected === "number" || typeof selected === "string" && /^[1-9][0-9]*$/.test(selected)) ? positiveId(selected) : null;
    if (!billingOrder || !orders.some(order => Number(order.orderId) === billingOrder)) return json({ error: orders.length ? "Selecteer een aangemaakte verkooporder van deze implementatie als billing order." : "Maak eerst de verkooporder voor deze implementatie aan." }, 400);
    const headers = getSmartTradePullHeaders("live", { "content-type": "application/json" });
    const claimPayload = JSON.stringify({ status: "pending", billingOrder, createdBy: actor.user.id, attemptedAt: new Date().toISOString(),
      ...(previousAttempt ? { previousAttempt, retryConfirmedBy: actor.user.id } : {}),
    });
    const claim = previousAttempt
      ? await query("update public.app_settings set payload = $2::jsonb, updated_at = now() where key = $1 and payload = $3::jsonb returning key", [key, claimPayload, JSON.stringify(previousAttempt)])
      : await query("insert into public.app_settings (key, payload) values ($1, $2::jsonb) on conflict (key) do nothing returning key", [key, claimPayload]);
    if (!claim.rows.length) return json({ error: "Dit implementatieticket wordt al aangemaakt. Probeer de status later opnieuw te controleren." }, 409);
    // Retain the claim on network errors or ambiguous replies: a retry must not create a duplicate.
    const response = await fetchWithSmartTradeTimeout("https://my.troublefree.nl/v3/api/ticketing/tickets", headers, "live", {
      method: "POST", body: JSON.stringify({ relation, name: "Implementatie", description: "Consultancy", labels: [100, 99], primaryLabel: 100, employee, priority: 2, defaultWorkType: 5, billingOrder, mainTask: { name: "Consultancy", assignedTo: { team: 100, relation: employee } } }),
    });
    const body = await response.json().catch(() => null);
    if (!response.ok) {
      if (response.status >= 400 && response.status < 500 && response.status !== 408) {
        await query("delete from public.app_settings where key = $1", [key]);
      }
      return json({ error: `Ticket aanmaken mislukt (status ${response.status}). Controleer de ticketrechten en instellingen in Troublefree.` }, 502);
    }
    const ticketId = positiveId(body?.data?.id ?? body?.id ?? body?.data);
    if (!ticketId) return json({ error: "Troublefree heeft het verzoek ontvangen, maar geen herkenbaar ticketnummer teruggegeven. Controleer het ticket in Troublefree; er wordt niet automatisch opnieuw een ticket aangemaakt." }, 502);
    await query("update public.app_settings set payload = $2::jsonb, updated_at = now() where key = $1", [key, JSON.stringify({ ticketId: String(ticketId), billingOrder, createdBy: actor.user.id, createdAt: new Date().toISOString() })]);
    return json({ ticketId: String(ticketId), billingOrder });
  } catch {
    return json({ error: "Ticket aanmaken kon niet worden bevestigd. Controleer eerst in Troublefree of het ticket is aangemaakt voordat je het opnieuw probeert." }, 502);
  }
}

type TicketContext = { params: Promise<{ implementationId: string }> };

async function ticketAccess(request: Request, context: TicketContext, write: boolean) {
  const actor = await requireLocalUser(request);
  if (!actor.ok) return { ok: false, status: 401, error: "Niet ingelogd." } as const;
  if (write && !isProtectedAdminEmail(actor.user.email)) return { ok: false, status: 403, error: "Je hebt geen rechten om een implementatieticket te koppelen." } as const;
  const { implementationId } = await context.params;
  const result = await executeLocalTableQuery({
    table: "implementations", action: "select", select: "id,deal_id,smart_trade_order_id,smart_trade_order_pending_at",
    filters: [{ column: "id", op: "eq", value: implementationId }], maybeSingle: true,
  }, { user: actor.user, profile: actor.profile });
  const implementation = result.data as TicketImplementation | null;
  if (!implementation) return { ok: false, status: 404, error: "Implementatie niet gevonden of niet toegankelijk." } as const;
  return { ok: true, key: `implementation-ticket:${implementation.id}`, actor, implementation } as const;
}

export async function GET(request: Request, context: TicketContext) {
  try {
    const access = await ticketAccess(request, context, false);
    if (!access.ok) return json({ error: access.error }, access.status);
    const { rows } = await query<{ payload: { ticketId?: string; billingOrder?: number } }>("select payload from public.app_settings where key = $1", [access.key]);
    if (new URL(request.url).searchParams.get("include") === "workedHours") {
      const ticketId = rows[0]?.payload.ticketId;
      if (!ticketId) return json({ error: "Koppel eerst een implementatieticket." }, 400);
      try { return json({ ticketId, ...await getImplementationTicketHours(ticketId) }); }
      catch { return json({ error: "Gewerkte uren zijn niet beschikbaar. Probeer het later opnieuw." }, 502); }
    }
    return json({ orders: await billingOrders(access.implementation), billingOrder: rows[0]?.payload.billingOrder ?? null, ticketId: rows[0]?.payload.ticketId ?? null, pending: Boolean(rows[0] && !rows[0].payload.ticketId) });
  } catch {
    return json({ error: "Gekoppeld implementatieticket laden mislukt." }, 500);
  }
}

export async function PUT(request: Request, context: TicketContext) {
  try {
    const access = await ticketAccess(request, context, true);
    if (!access.ok) return json({ error: access.error }, access.status);
    const body = await request.json().catch(() => null);
    const input = body?.ticketId;
    const ticketId = (typeof input === "string" && /^\d+$/.test(input.trim())) || typeof input === "number" ? positiveId(input) : null;
    if (!ticketId) return json({ error: "Vul een geldig numeriek ticket-ID in." }, 400);
    if (body?.expectedTicketId !== undefined) {
      const expected = typeof body.expectedTicketId === "string" && /^\d+$/.test(body.expectedTicketId) ? positiveId(body.expectedTicketId) : null;
      if (!expected) return json({ error: "Het huidige ticket-ID ontbreekt of is ongeldig." }, 400);
      const result = await query("update public.app_settings set payload = payload || $3::jsonb, updated_at = now() where key = $1 and payload->>'ticketId' = $2 returning key", [access.key, String(expected), JSON.stringify({
        ticketId: String(ticketId), billingOrder: null, previousTicketId: String(expected), source: "manual", linkedBy: access.actor.user.id, linkedAt: new Date().toISOString(),
      })]);
      if (!result.rows.length) return json({ error: "De ticketkoppeling is gewijzigd. Vernieuw de pagina voordat je opnieuw opslaat." }, 409);
      return json({ ticketId: String(ticketId) });
    }
    // Share the same durable record as automatic creation, so linking and creation cannot race.
    await query("insert into public.app_settings (key, payload) values ($1, $2::jsonb) on conflict (key) do nothing", [access.key, JSON.stringify({
      ticketId: String(ticketId), source: "manual", linkedBy: access.actor.user.id, linkedAt: new Date().toISOString(),
    })]);
    const { rows } = await query<{ payload: { ticketId?: string } }>("select payload from public.app_settings where key = $1", [access.key]);
    const savedId = rows[0]?.payload.ticketId;
    if (savedId !== String(ticketId)) return json({ error: savedId
      ? `Deze implementatie is al gekoppeld aan ticket ${savedId}.`
      : "Er loopt al een ticketaanmaak of de uitkomst is onbekend. Controleer dit eerst voordat je een bestaand ticket koppelt." }, 409);
    return json({ ticketId: savedId });
  } catch {
    return json({ error: "Bestaand implementatieticket koppelen mislukt." }, 500);
  }
}

export async function DELETE(request: Request, context: TicketContext) {
  try {
    const access = await ticketAccess(request, context, true);
    if (!access.ok) return json({ error: access.error }, access.status);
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
