import { createHash } from "node:crypto";
import type { PoolClient } from "pg";
import { LOCAL_SESSION_COOKIE } from "./local-auth-shared";
import { AUDIT_TABLES } from "./audit-schema";

export function isAuditedMutation(sql: string) {
  if (!/^\s*(insert|update|delete|with)\b/i.test(sql)) return false;
  if (/^\s*update\s+(?:public\.)?app_sessions\s+set\s+last_seen_at\s*=/i.test(sql)) return false;
  return AUDIT_TABLES.some(table => new RegExp(`\\b${table}\\b`, "i").test(sql));
}
export function auditSessionToken(headers: Pick<Headers, "get">) {
  const authorization = headers.get("authorization");
  if (authorization?.startsWith("Bearer ")) return authorization.slice(7);
  const cookie = (headers.get("cookie") || "").split(";").map(part => part.trim()).find(part => part.startsWith(`${LOCAL_SESSION_COOKIE}=`));
  if (!cookie) return null;
  try { return decodeURIComponent(cookie.slice(LOCAL_SESSION_COOKIE.length + 1)); } catch { return null; }
}
async function requestHeaders() {
  try {
    const { headers } = await import("next/headers");
    return await headers();
  } catch { return null; } // Background jobs and schema setup have no request.
}
export async function setAuditActor(client: Pick<PoolClient, "query">, transactionLocal = true) {
  const headers = await requestHeaders();
  const token = headers ? auditSessionToken(headers) : null;
  let actor: { id?: string; name: string; email?: string } = { name: headers ? "Klant / niet ingelogd" : "Systeem" };
  if (token) {
    const result = await client.query<{ id: string; name: string; email: string }>(
      `select p.id, coalesce(nullif(p.full_name,''),p.email,p.id::text) as name, p.email
       from public.app_sessions s join public.profiles p on p.id=s.user_id
       where s.token_hash=$1 and s.expires_at>now() limit 1`,
      [createHash("sha256").update(token).digest("hex")],
    );
    actor = result.rows[0] ?? { name: "Onbekende sessie" };
  }
  await client.query("select set_config('sales.audit_actor',$1,$2)", [JSON.stringify(actor), transactionLocal]);
}
