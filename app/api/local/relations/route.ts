import { editRelation } from "@/lib/mobile-relation-edit";
import { getLocalSessionFromRequest } from "@/lib/local-auth";
import { readLocalRoleTabAccess } from "@/lib/role-tab-access-storage";
import { canAccessTab, canWriteTab, USER_ROLES } from "@/lib/role-tabs";
import { changes, currentDirectory } from "@/lib/relation-directory";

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
