import { getLocalSessionFromRequest } from "@/lib/local-auth";
import { readLocalRoleTabAccess } from "@/lib/role-tab-access-storage";
import { canAccessTab, USER_ROLES } from "@/lib/role-tabs";
import { assetChanges, currentAssets } from "@/lib/asset-directory";

export const runtime = "nodejs";
const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "private, no-store", "X-Assets-Schema": "1" } });

export async function POST(request: Request) {
  try {
    const session = await getLocalSessionFromRequest(request);
    if (!session) return json({ error: "Log opnieuw in." }, 401);
    const { role, must_set_password } = session.user.user_metadata;
    const access = await readLocalRoleTabAccess(true);
    if (must_set_password || !role || !USER_ROLES.includes(role)) {
      return json({ error: "Geen toegang tot assets." }, 403);
    }
    const quotes = canAccessTab(role, "relations", access) && canAccessTab(role, "assets", access);
    if (!quotes && !canAccessTab(role, "assetDirectory", access)) {
      return json({ error: "Geen toegang tot assets." }, 403);
    }

    if (!request.headers.get("content-type")?.startsWith("application/json") ||
        Number(request.headers.get("content-length")) > 6_000_000) {
      return json({ error: "Ongeldige aanvraag." }, 400);
    }
    const body = await request.json().catch(() => null);
    if (typeof body?.cursor !== "string" || body.cursor.length > 128 ||
        (body.versions !== undefined && (!body.versions || typeof body.versions !== "object" ||
         Array.isArray(body.versions) || Object.entries(body.versions).some(([id, version]) =>
           !/^\d+$/.test(id) || typeof version !== "string" || !/^[a-f0-9]{32}$/.test(version))))) {
      return json({ error: "Ongeldige synchronisatie." }, 400);
    }
    const current = currentAssets(!quotes);
    if (!current) return json({ data: { pending: true } }, 202);
    return json({ data: assetChanges(current, body.cursor, body.versions) });
  } catch {
    return json({ error: "Assets tijdelijk niet beschikbaar." }, 503);
  }
}
