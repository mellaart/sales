"use client";

import { useEffect, useState } from "react";
import TicketEmployeeSelect from "@/components/ticket-employee-select";
import type { TicketEmployee } from "@/lib/implementation-ticket-creation";

export default function ImplementationTicketPanel({ implementationId, assignedConsultantId, canManage, onChanged }: {
  implementationId: string; assignedConsultantId?: string | null; canManage: boolean; onChanged: () => void;
}) {
  const [ticket, setTicket] = useState<{ ticketId: string | null; pending: boolean; orders: Array<{ orderId: string; reference: string }>; employeeRequired: boolean; employees: TicketEmployee[]; billingOrder?: number | null } | null>(null);
  const [billingOrder, setBillingOrder] = useState("");
  const [employee, setEmployee] = useState("");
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
      if (!controller.signal.aborted) {
        setTicket(data);
        setBillingOrder(data.billingOrder ? String(data.billingOrder) : data.orders?.length === 1 ? data.orders[0].orderId : "");
        setEmployee("");
      }
    }).catch(error => { if (!controller.signal.aborted) setMessage(error.message); });
    return () => controller.abort();
  }, [endpoint, assignedConsultantId, revision]);

  const canCreate = Boolean(ticket && billingOrder && (!ticket.employeeRequired || employee));

  async function run(unlink: boolean) {
    if (!canManage || busy || !ticket || ticket.pending || (unlink ? !ticket.ticketId : !canCreate)) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(endpoint, { method: unlink ? "DELETE" : "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(unlink ? { expectedTicketId: ticket.ticketId } : { billingOrder, employee }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Ticket verwerken mislukt.");
      setTicket({ ...ticket, ticketId: data.ticketId || null, pending: false, billingOrder: data.billingOrder ?? null });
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
    {!ticket?.ticketId ? <label><span className="input-label">Billing order (verkooporder)</span>
      <select className="input" value={billingOrder} disabled={busy || !canManage || !ticket} onChange={event => setBillingOrder(event.target.value)}>
        <option value="">{ticket?.orders.length ? "Selecteer de verkooporder" : "Maak eerst de implementatieorder aan via de deal"}</option>
        {ticket?.orders.map(order => <option key={order.orderId} value={order.orderId}>{order.orderId} — {order.reference}</option>)}
      </select>
    </label> : ticket.billingOrder ? <p>Billing order: {ticket.billingOrder}</p> : null}
    {canManage && ticket && !ticket.ticketId ? ticket.employeeRequired ? (
      <TicketEmployeeSelect employees={ticket.employees} value={employee} disabled={busy || ticket.pending} onChange={setEmployee} />
    ) : <p>Er is nog geen implementatieconsultant toegewezen. Het ticket wordt zonder medewerker aangemaakt.</p> : null}
    {canManage ? <button type="button" className="secondary-button" disabled={busy || !ticket || ticket.pending || (!ticket.ticketId && !canCreate)} onClick={() => void run(Boolean(ticket?.ticketId))}>
      {busy ? "Verwerken..." : ticket?.ticketId ? "Ticket ontkoppelen" : "Implementatie ticket aanmaken"}
    </button> : null}
    <button type="button" className="secondary-button" disabled={busy} onClick={() => { setRevision(value => value + 1); onChanged(); }}>Status vernieuwen</button>
    {message ? <p role="status">{message}</p> : null}
  </section>;
}
