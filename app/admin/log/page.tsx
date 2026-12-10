"use client";
import { useEffect, useState } from "react";
import { ClipboardList, RefreshCw, Search } from "lucide-react";
import { useAuth } from "@/components/auth-provider";
import { AUDIT_ACTION_LABELS, AUDIT_ENTITY_LABELS, AUDIT_FIELD_LABELS, type AuditLogEntry } from "@/lib/audit-log";
import styles from "./log.module.css";
const initialFilters = { q: "", entity: "", action: "", from: "", to: "" };
const formatTime = (date: string) => new Intl.DateTimeFormat("nl-NL", { dateStyle: "short", timeStyle: "medium", timeZone: "Europe/Amsterdam" }).format(new Date(date));
function formatValue(value: unknown) {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "boolean") return value ? "Ja" : "Nee";
  return String(value);
}
export default function LogPage() {
  const { role, loading: authLoading } = useAuth();
  const [filters, setFilters] = useState(initialFilters);
  const [applied, setApplied] = useState(initialFilters);
  const [cursors, setCursors] = useState<string[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [entries, setEntries] = useState<AuditLogEntry[]>([]);
  const [busy, setBusy] = useState(true);
  const [denied, setDenied] = useState(false);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const cursor = cursors.at(-1) || "";
  useEffect(() => {
    if (!role) return;
    const controller = new AbortController();
    setBusy(true); setDenied(false); setError(""); setEntries([]); setNextCursor(null);
    const params = new URLSearchParams({ ...applied, cursor });
    fetch(`/api/admin/log?${params}`, { cache: "no-store", signal: controller.signal }).then(async response => {
      const data = await response.json();
      if (response.status === 403 && !controller.signal.aborted) setDenied(true);
      if (!response.ok) throw new Error(data.error || "Log laden mislukt.");
      if (!controller.signal.aborted) { setEntries(data.entries); setNextCursor(data.nextCursor); }
    }).catch(error => { if (!controller.signal.aborted) setError(error.message); })
      .finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [role, applied, cursor, revision]);
  if (authLoading) return <div className="page-shell"><div className="container"><p>Log laden...</p></div></div>;
  if (!role || denied) return <div className="page-shell"><div className="container"><h1>Geen toegang</h1><p>Je hebt geen toegang tot het log.</p></div></div>;
  return <div className="page-shell"><main className="container">
    <section className="card panel">
      <div className="top-row"><div><div className="eyebrow">Admin</div><h1 className="headline">Log</h1><p className="subtext">Gebruikersacties en wijzigingen. Nieuwe acties worden vanaf de ingebruikname van dit log vastgelegd.</p></div><div className="icon-badge"><ClipboardList size={26} /></div></div>
      <form className={styles.filters} onSubmit={event => { event.preventDefault(); setCursors([]); setApplied({ ...filters }); }}>
        <label className="input-wrap"><span className="input-label">Zoeken</span><input className="input" placeholder="Gebruiker, klant of record" value={filters.q} maxLength={150} onChange={event => setFilters({ ...filters, q: event.target.value })} /></label>
        <label className="input-wrap"><span className="input-label">Onderdeel</span><select value={filters.entity} onChange={event => setFilters({ ...filters, entity: event.target.value })}><option value="">Alle onderdelen</option>{Object.entries(AUDIT_ENTITY_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        <label className="input-wrap"><span className="input-label">Actie</span><select value={filters.action} onChange={event => setFilters({ ...filters, action: event.target.value })}><option value="">Alle acties</option>{Object.entries(AUDIT_ACTION_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        <label className="input-wrap"><span className="input-label">Vanaf</span><input className="input" type="date" value={filters.from} onChange={event => setFilters({ ...filters, from: event.target.value })} /></label>
        <label className="input-wrap"><span className="input-label">Tot en met</span><input className="input" type="date" min={filters.from || undefined} value={filters.to} onChange={event => setFilters({ ...filters, to: event.target.value })} /></label>
        <button className="primary-button" disabled={busy}><Search size={16} /> Zoeken</button>
      </form>
      <div className={styles.toolbar}><span className="subtext">Tijden in Nederland · Pagina {cursors.length + 1}</span><button type="button" className="secondary-button" disabled={busy} onClick={() => { setCursors([]); setRevision(value => value + 1); }}><RefreshCw size={16} /> Vernieuwen</button></div>
      {error ? <p className={styles.error} role="alert">{error}</p> : null}
      {busy ? <p role="status">Log laden...</p> : !error && !entries.length ? <div className="empty-state">Geen logmeldingen gevonden.</div> : null}
      {!busy && entries.length > 0 ? <div className={styles.tableWrap}><table className={styles.table}><thead><tr><th>Tijdstip</th><th>Gebruiker</th><th>Actie</th><th>Onderdeel</th><th>Wijziging</th></tr></thead><tbody>
        {entries.map(entry => <tr key={entry.id}>
          <td className={styles.time}>{formatTime(entry.created_at)}</td>
          <td><strong>{entry.actor_name}</strong>{entry.actor_email ? <span className={styles.secondary}>{entry.actor_email}</span> : null}</td>
          <td>{AUDIT_ACTION_LABELS[entry.action] || entry.action}</td>
          <td>{AUDIT_ENTITY_LABELS[entry.entity_type] || entry.entity_type}</td>
          <td><strong>{entry.entity_label}</strong><details><summary>Details</summary><span className={styles.secondary}>Record: {entry.entity_id}</span>{entry.changed_fields.length ? <ul>{entry.changed_fields.map(field => <li key={field}>{AUDIT_FIELD_LABELS[field] || field}{entry.changes[field] ? `: ${formatValue(entry.changes[field].before)} → ${formatValue(entry.changes[field].after)}` : ""}</li>)}</ul> : <p>{AUDIT_ACTION_LABELS[entry.action]}</p>}</details></td>
        </tr>)}
      </tbody></table></div> : null}
      <div className={styles.pagination}><button type="button" className="secondary-button" disabled={busy || !cursors.length} onClick={() => setCursors(values => values.slice(0, -1))}>Vorige</button><button type="button" className="secondary-button" disabled={busy || !nextCursor} onClick={() => { if (nextCursor) setCursors(values => [...values, nextCursor]); }}>Volgende</button></div>
    </section>
  </main></div>;
}
