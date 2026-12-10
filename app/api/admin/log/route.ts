import { NextResponse } from "next/server";
import { requireLocalUser, isLocalAdmin } from "@/lib/local-auth";
import { query } from "@/lib/local-db";
import { buildAuditLogQuery } from "@/lib/audit-log-query";
import type { AuditLogEntry } from "@/lib/audit-log";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
export async function GET(request: Request) {
  try {
    const actor = await requireLocalUser(request);
    if (!actor.ok) return json({ error: "Niet ingelogd." }, 401);
    if (!isLocalAdmin(actor.profile)) return json({ error: "Alleen beheerders kunnen het log bekijken." }, 403);
    let input: ReturnType<typeof buildAuditLogQuery>;
    try { input = buildAuditLogQuery(new URL(request.url).searchParams); }
    catch (error) { return json({ error: error instanceof Error ? error.message : "Ongeldig filter." }, 400); }
    const result = await query<AuditLogEntry>(input.sql, input.values);
    const entries = result.rows.slice(0, 50);
    return json({ entries, nextCursor: result.rows.length > 50 ? entries[49].id : null });
  } catch { return json({ error: "Log laden mislukt. Probeer het opnieuw." }, 500); }
}
