import { AUDIT_ACTION_LABELS, AUDIT_ENTITY_LABELS } from "./audit-log";
export function buildAuditLogQuery(params: URLSearchParams) {
  const values: unknown[] = [];
  const where: string[] = [];
  const add = (value: unknown) => { values.push(value); return `$${values.length}`; };
  const search = (params.get("q") || "").trim().slice(0, 150);
  if (search) {
    const p = add(`%${search.replace(/[\\%_]/g, "\\$&")}%`);
    where.push(`(actor_name ilike ${p} or actor_email ilike ${p} or entity_label ilike ${p} or entity_id ilike ${p})`);
  }
  for (const [parameter, column, allowed] of [["entity", "entity_type", AUDIT_ENTITY_LABELS], ["action", "action", AUDIT_ACTION_LABELS]] as const) {
    const value = params.get(parameter);
    if (value) {
      if (!Object.hasOwn(allowed, value)) throw new Error("Ongeldig logfilter.");
      where.push(`${column}=${add(value)}`);
    }
  }
  for (const parameter of ["from", "to"] as const) {
    const value = params.get(parameter);
    if (!value) continue;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value) throw new Error("Ongeldige datum.");
    const p = add(value);
    where.push(parameter === "from"
      ? `created_at >= (${p}::date::timestamp at time zone 'Europe/Amsterdam')`
      : `created_at < ((${p}::date + 1)::timestamp at time zone 'Europe/Amsterdam')`);
  }
  const cursor = params.get("cursor");
  if (cursor) {
    if (!/^\d{1,18}$/.test(cursor)) throw new Error("Ongeldige paginaselectie.");
    where.push(`(entry.created_at, entry.id) < (
      select created_at, id from public.audit_log where id = ${add(cursor)}::bigint
    )`);
  }
  return { sql: `select id::text,created_at,actor_name,actor_email,action,entity_type,entity_id,entity_label,changed_fields,changes
    from public.audit_log as entry ${where.length ? `where ${where.join(" and ")}` : ""}
    order by entry.created_at desc, entry.id desc limit 51`, values };
}
