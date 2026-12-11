"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Paperclip } from "lucide-react";
import { DEAL_ATTACHMENT_ACCEPT, DEAL_ATTACHMENT_MAX_COUNT, DEAL_ATTACHMENT_MAX_TOTAL, uploadDealAttachments, validateDealAttachment, type DealAttachment, type PendingDealAttachment } from "@/lib/deal-attachments";

export function PendingAttachmentPicker({ value, onChange, disabled = false, actions, actionsClassName }: { value: PendingDealAttachment[]; onChange: (value: PendingDealAttachment[]) => void; disabled?: boolean; actions?: ReactNode; actionsClassName?: string }) {
  const input = useRef<HTMLInputElement>(null);
  const dragDepth = useRef(0);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (disabled) { dragDepth.current = 0; setDragging(false); }
  }, [disabled]);
  function addFiles(files: File[]) {
      if (disabled || files.length === 0) return;
      const invalid = files.map(validateDealAttachment).find(Boolean);
      if (invalid) { setError(invalid); return; }
      if (value.length + files.length > DEAL_ATTACHMENT_MAX_COUNT || [...value.map(item => item.file), ...files].reduce((sum, file) => sum + file.size, 0) > DEAL_ATTACHMENT_MAX_TOTAL) { setError("Maximaal 10 bijlagen en 50 MB per deal."); return; }
      setError("");
      onChange([...value, ...files.map(file => ({ id: crypto.randomUUID(), file, fileName: file.name, fileSize: file.size, sendWithQuote: false }))]);
  }
  return <div className={`deal-attachments deal-attachment-dropzone${dragging && !disabled ? " is-dragging" : ""}`}
    onDragEnter={event => {
      if (!event.dataTransfer.types.includes("Files")) return;
      event.preventDefault();
      if (!disabled) { dragDepth.current += 1; setDragging(true); }
    }}
    onDragOver={event => {
      if (!event.dataTransfer.types.includes("Files")) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = disabled ? "none" : "copy";
    }}
    onDragLeave={event => {
      event.preventDefault();
      dragDepth.current = Math.max(0, dragDepth.current - 1);
      if (dragDepth.current === 0) setDragging(false);
    }}
    onDrop={event => {
      event.preventDefault();
      dragDepth.current = 0;
      setDragging(false);
      addFiles(Array.from(event.dataTransfer.files));
    }}>
    <input ref={input} hidden type="file" multiple accept={DEAL_ATTACHMENT_ACCEPT} disabled={disabled} onChange={event => {
      const files = Array.from(event.target.files ?? []);
      event.target.value = "";
      addFiles(files);
    }} />
    <div className={actionsClassName}>
      {actions}
      <button type="button" className="primary-button" disabled={disabled} onClick={() => input.current?.click()}><Paperclip size={16} /> Bijlage toevoegen</button>
    </div>
    <p className="subtext" aria-live="polite">{dragging && !disabled ? "Laat los om de bijlagen toe te voegen." : "Sleep bijlagen hierheen of klik op Bijlage toevoegen."}</p>
    {value.map(item => <div className="deal-attachment-row" key={item.id}>
      <span>{item.fileName}</span>
      <label><input type="checkbox" checked={item.sendWithQuote} disabled={disabled} onChange={event => onChange(value.map(row => row.id === item.id ? { ...row, sendWithQuote: event.target.checked } : row))} /> Meesturen met offerte</label>
      <button type="button" className="secondary-button" disabled={disabled} onClick={() => onChange(value.filter(row => row.id !== item.id))}>Verwijderen</button>
    </div>)}
    {error ? <p role="alert">{error}</p> : null}
  </div>;
}

export default function DealAttachments({ dealId }: { dealId: string }) {
  const [attachments, setAttachments] = useState<DealAttachment[]>([]);
  const [pending, setPending] = useState<PendingDealAttachment[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const endpoint = `/api/deals/${encodeURIComponent(dealId)}/attachments`;
  async function reload() {
    const response = await fetch(endpoint, { cache: "no-store" });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Bijlagen laden mislukt.");
    setAttachments(result.attachments);
  }
  useEffect(() => {
    let active = true;
    fetch(endpoint, { cache: "no-store" }).then(async response => {
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Bijlagen laden mislukt.");
      if (active) setAttachments(result.attachments);
    }).catch(error => { if (active) setError(error.message); });
    return () => { active = false; };
  }, [endpoint]);
  async function change(id: string, sendWithQuote?: boolean) {
    setBusy(true); setError("");
    try {
      const response = await fetch(`${endpoint}/${id}`, { method: sendWithQuote === undefined ? "DELETE" : "PATCH", headers: { "Content-Type": "application/json" }, body: sendWithQuote === undefined ? undefined : JSON.stringify({ sendWithQuote }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Bijlage wijzigen mislukt.");
      await reload();
    } catch (error) { setError(error instanceof Error ? error.message : "Bijlage wijzigen mislukt."); }
    finally { setBusy(false); }
  }
  return <div className="section">
    <div className="section-title"><Paperclip size={16} /> Bijlagen bij Diversen</div>
    <p className="subtext">Alleen aangevinkte bijlagen worden met de offertemail meegestuurd. Verzendkeuzes worden direct opgeslagen; sla nieuwe bijlagen op met de knop hieronder.</p>
    {attachments.map(item => <div className="deal-attachment-row" key={item.id}>
      <a href={`${endpoint}/${item.id}`} download>{item.fileName}</a>
      <label><input type="checkbox" checked={item.sendWithQuote} disabled={busy} onChange={event => void change(item.id, event.target.checked)} /> Meesturen met offerte</label>
      <button type="button" className="secondary-button" disabled={busy} onClick={() => void change(item.id)}>Verwijderen</button>
    </div>)}
    <PendingAttachmentPicker value={pending} onChange={setPending} disabled={busy} />
    {pending.length ? <button type="button" className="primary-button" disabled={busy} onClick={async () => {
      setBusy(true); setError("");
      try { await uploadDealAttachments(dealId, pending); setPending([]); await reload(); }
      catch (error) { setError(error instanceof Error ? error.message : "Upload mislukt."); }
      finally { setBusy(false); }
    }}>{busy ? "Bijlagen opslaan…" : "Bijlagen opslaan"}</button> : null}
    {error ? <p role="alert">{error}</p> : null}
  </div>;
}
