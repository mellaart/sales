import { NextResponse } from "next/server";
import { requireLocalUser } from "@/lib/local-auth";
import { query } from "@/lib/local-db";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export async function GET(request: Request) {
  try {
    const actor = await requireLocalUser(request);
    if (!actor.ok) return json({ error: "Niet ingelogd." }, 401);
    const { rows } = await query<{ payload: Record<string, boolean> }>(
      "select payload from public.app_settings where key = $1",
      [`work-activities-preferences:${actor.user.id}`],
    );
    return json({ groups: rows[0]?.payload ?? {} });
  } catch {
    return json({ error: "Weergavevoorkeur laden mislukt. Vernieuw de pagina." }, 500);
  }
}

export async function POST(request: Request) {
  try {
    const actor = await requireLocalUser(request);
    if (!actor.ok) return json({ error: "Niet ingelogd." }, 401);
    const body = await request.json().catch(() => null);
    const groups = body?.groups;
    if (!groups || typeof groups !== "object" || Array.isArray(groups)) return json({ error: "Ongeldige groepen." }, 400);
    const entries = Object.entries(groups);
    if (!entries.length || entries.length > 100 || entries.some(([key, value]) =>
      key.length > 200 || !/^(category:(tasks|expansions)|(task|expansion|module):[a-zA-Z0-9_-]+)$/.test(key) || typeof value !== "boolean"
    )) return json({ error: "Kies open of ingeklapt voor een geldige groep." }, 400);
    await query(
      `insert into public.app_settings (key, payload) values ($1, $2::jsonb)
       on conflict (key) do update set payload = app_settings.payload || excluded.payload, updated_at = now()`,
      [`work-activities-preferences:${actor.user.id}`, JSON.stringify(groups)],
    );
    return json({ groups });
  } catch {
    return json({ error: "Weergavevoorkeur opslaan mislukt. Probeer opnieuw." }, 500);
  }
}
