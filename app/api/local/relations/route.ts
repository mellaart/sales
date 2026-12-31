import { editRelation } from "@/lib/mobile-relation-edit";
import { getLocalSessionFromRequest } from "@/lib/local-auth";
import { readLocalRoleTabAccess } from "@/lib/role-tab-access-storage";
import { canAccessTab, canWriteTab, USER_ROLES } from "@/lib/role-tabs";
import { query } from "@/lib/local-db";
import { changes, currentDirectory, editableRecord } from "@/lib/relation-directory";

export const runtime = "nodejs";
const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "private, no-store", "X-Relations-Schema": "2" } });

export async function POST(request: Request) {
  try {
    const session = await getLocalSessionFromRequest(request);
    if (!session) return json({ error: "Log opnieuw in." }, 401);
    const { role, must_set_password } = session.user.user_metadata;
    if (must_set_password || !role || !USER_ROLES.includes(role) ||
        !canAccessTab(role, "relations", await readLocalRoleTabAccess(true))) {
      return json({ error: "Geen toegang tot relaties." }, 403);
    }

    if (!request.headers.get("content-type")?.startsWith("application/json") ||
        Number(request.headers.get("content-length")) > 6_000_000) {
      return json({ error: "Ongeldige aanvraag." }, 400);
    }
    const body = await request.json().catch(() => null);
    if (body?.quotesFor !== undefined) {
      const id = body.quotesFor;
      if (typeof id !== "string" || !/^[1-9]\d{0,15}$/.test(id) || !Number.isSafeInteger(Number(id)) || body.edit !== undefined)
        return json({error:"Ongeldig relatienummer."},400);
      if (!canAccessTab(role, "deals", await readLocalRoleTabAccess(true)))
        return json({error:"Geen toegang tot offertes."},403);
      if (!await editableRecord(id,null)) return json({error:"Relatie niet beschikbaar."},404);
      // Mirror the mobile Offertes scope. Explicit links override older expansion inputs.
      const { rows } = await query(`
        select id, user_id, customer_name, contact_name, customer_email, quote_title, package_name,
               created_at, archived_at, monthly_total, implementation_total, approval_requested_at,
               approval_expires_at, accepted_at, accepted_by_name, valid_until
        from public.deals
        where ($2::boolean or user_id = $3)
          and (smart_trade_relation_id = $1::bigint
               or (smart_trade_relation_id is null
                   and ltrim(btrim(calculator_inputs #>> '{assetsExpansion,relationId}'), '0') = ($1::bigint)::text))
        order by created_at desc, id desc
      `, [id, role === "consultant", session.user.id]);
      return json({ data: {relationId:id, quotes:rows} });
    }
    if (body?.edit !== undefined) {
      if ((role !== "manager" && role !== "admin") || !canWriteTab(role, "relations", await readLocalRoleTabAccess(true))) {
        return json({ error: "Geen schrijfrecht voor relaties." }, 403);
      }
      const result = await editRelation(body.edit);
      return "error" in result ? json({ error: result.error }, result.status) : json({ data: result });
    }
    if (typeof body?.cursor !== "string" || body.cursor.length > 128 ||
        (body.versions !== undefined && (!body.versions || typeof body.versions !== "object" ||
         Array.isArray(body.versions) || Object.entries(body.versions).some(([id, version]) =>
           !/^\d+$/.test(id) || typeof version !== "string" || !/^[a-f0-9]{32}$/.test(version))))) {
      return json({ error: "Ongeldige synchronisatie." }, 400);
    }
    const current = currentDirectory();
    if (!current) return json({ data: { pending: true } }, 202);
    return json({ data: changes(current, body.cursor, body.versions) });
  } catch {
    return json({ error: "Relaties tijdelijk niet beschikbaar." }, 503);
  }
}
