"use client";

import { useEffect, useState } from "react";

export default function ImplementationTicketPanel({ implementationId, canManage, onChanged }: { implementationId: string; canManage: boolean; onChanged: () => void }) {
  const [ticket, setTicket] = useState<{ ticketId: string | null; pending: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [revision, setRevision] = useState(0);
  const endpoint = `/api/implementations/${encodeURIComponent(implementationId)}/ticket`;
  useEffect(() => {
    const controller = new AbortController();
    setTicket(null);
    void fetch(endpoint, { cache: "no-store", signal: controller.signal }).then(async response => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Ticketstatus laden mislukt.");
      if (!controller.signal.aborted) setTicket(data);
    }).catch(error => { if (!controller.signal.aborted) setMessage(error.message); });
    return () => controller.abort();
  }, [endpoint, revision]);

  async function run(unlink: boolean) {
    if (!canManage || busy || !ticket || ticket.pending || (unlink && !ticket.ticketId)) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(endpoint, { method: unlink ? "DELETE" : "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(unlink ? { expectedTicketId: ticket.ticketId } : {}) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Ticket verwerken mislukt.");
      setTicket({ ticketId: data.ticketId || null, pending: false });
      setMessage(unlink ? "Ticket ontkoppeld. Het ticket blijft bestaan in Troublefree. Je kunt nu een nieuw ticket aanmaken." : `Implementatie ticket ${data.ticketId} gekoppeld.`);
      onChanged();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Ticket verwerken mislukt.");
      setRevision(value => value + 1);
    } finally { setBusy(false); }
  }

  return <section className="card panel deal-upselling-ticket">
    <h2>Implementatie ticket</h2>
    <p>{ticket?.ticketId ? `Ticket ${ticket.ticketId}` : ticket?.pending ? "Een eerdere ticketaanmaak is nog niet bevestigd. Controleer het ticket in Troublefree en open de deal om de poging te verwerken." : ticket ? "Geen ticket gekoppeld." : "Ticketstatus laden..."}</p>
    {canManage ? <button type="button" className="secondary-button" disabled={busy || !ticket || ticket.pending} onClick={() => void run(Boolean(ticket?.ticketId))}>
      {busy ? "Verwerken..." : ticket?.ticketId ? "Ticket ontkoppelen" : "Implementatie ticket aanmaken"}
    </button> : null}
    <button type="button" className="secondary-button" disabled={busy} onClick={() => { setRevision(value => value + 1); onChanged(); }}>Status vernieuwen</button>
    {message ? <p role="status">{message}</p> : null}
  </section>;
}
