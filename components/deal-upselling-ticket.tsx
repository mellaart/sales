"use client";

import { getImplementationTicketName } from "@/lib/implementation-ticket-name";
import { useEffect, useState } from "react";
import type { CreatedModuleOrder } from "@/lib/implementation-order-batch";
import TicketEmployeeSelect from "@/components/ticket-employee-select";
import type { TicketEmployee } from "@/lib/implementation-ticket-creation";

type TicketState = { ticketId: string | null; orderId: string | null; pending: boolean; orders: CreatedModuleOrder[]; employees: TicketEmployee[]; relationId: number | null };
export default function DealUpsellingTicket({ dealId, accepted, canManage, orderRevision }: { dealId: string; accepted: boolean; canManage: boolean; orderRevision: string }) {
  const [state, setState] = useState<TicketState | null>(null);
  const [orderId, setOrderId] = useState("");
  const [employee, setEmployee] = useState("");
  const [existingTicketId, setExistingTicketId] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [revision, setRevision] = useState(0);
  const endpoint = `/api/deals/${encodeURIComponent(dealId)}/ticket`;
  useEffect(() => {
    const controller = new AbortController();
    setState(null);
    setMessage("");
    void fetch(endpoint, { cache: "no-store", signal: controller.signal }).then(async response => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Ticketstatus laden mislukt.");
      if (controller.signal.aborted) return;
      setState(data);
      setEmployee("");
      setOrderId(current => data.orderId || (data.orders.some((order: CreatedModuleOrder) => order.orderId === current) ? current : data.orders.length === 1 ? data.orders[0].orderId : ""));
    }).catch(error => { if (!controller.signal.aborted) setMessage(error.message); });
    return () => controller.abort();
  }, [endpoint, orderRevision, revision]);

  async function unlinkTicket() {
    if (busy || !canManage || !state?.ticketId) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(endpoint, { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ expectedTicketId: state.ticketId }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Ticket ontkoppelen mislukt.");
      setState({ ...state, ticketId: null, orderId: null, pending: false });
      setMessage("Ticket ontkoppeld. Het ticket blijft bestaan in Troublefree. Je kunt nu een nieuw ticket aanmaken.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Ticket ontkoppelen mislukt."); }
    finally { setBusy(false); }
  }

  async function linkTicket() {
    if (busy || !canManage || !state || state.pending || state.ticketId) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(endpoint, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ ticketId: existingTicketId.trim() }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Ticket koppelen mislukt.");
      setState({ ...state, ticketId: data.ticketId, orderId: data.orderId, pending: false });
      setExistingTicketId("");
      setMessage(`Implementatie ticket ${data.ticketId} gekoppeld.`);
    } catch (error) { setMessage(error instanceof Error ? error.message : "Ticket koppelen mislukt."); }
    finally { setBusy(false); }
  }

  async function createTicket() {
    if (busy || !state || !canManage || !accepted || !state.relationId || !orderId || !employee) return;
    if (state.pending && !window.confirm("Heb je in Troublefree gecontroleerd dat er geen ticket is aangemaakt? Alleen dan kun je veilig opnieuw proberen.")) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(endpoint, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ orderId, employee, retryConfirmed: state.pending }) });
      const data = await response.json();
      if (!response.ok) {
        // Refresh the durable claim after ambiguous failures before allowing another attempt.
        const status = await fetch(endpoint, { cache: "no-store" }).then(r => r.ok ? r.json() : null).catch(() => null);
        setState(status);
        setEmployee(current => status?.employees?.some((option: TicketEmployee) => String(option.id) === current) ? current : "");
        throw new Error(data.error || "Ticket aanmaken mislukt.");
      }
      setState({ ...state, ticketId: data.ticketId, orderId, pending: false });
      setMessage(`Implementatie ticket ${data.ticketId} ${data.alreadyCreated ? "bestaat al" : "aangemaakt"}.`);
    } catch (error) { setMessage(error instanceof Error ? error.message : "Ticket aanmaken mislukt."); }
    finally { setBusy(false); }
  }

  return <section className="card panel deal-upselling-ticket">
    <h2>Implementatie ticket</h2>
    <p>Naam: <strong>{getImplementationTicketName(state?.orders.find(order => order.orderId === orderId)?.reference)}</strong> · Prioriteit: <strong>2 - Middel</strong></p>
    <p>Primair label: Consultancy · Labels: Fixed fee, Consultancy</p>
    <p>Relatie: {state?.relationId ?? "Nog niet gekoppeld"} · Standaard werktype: Orderbasis</p>
    <h3>Gemaakte kosten</h3>
    {state?.ticketId ? <p>Ticket <strong>{state.ticketId}</strong>{state.orderId ? <> · Billing order (verkooporder): <strong>{state.orderId}</strong></> : null}</p> : <>
      {canManage ? <div className="implementation-ticket-actions">
        <label><span className="input-label">Bestaand ticketnummer</span>
          <input className="input" type="text" inputMode="numeric" pattern="[0-9]+" placeholder="Bijvoorbeeld 12345"
            value={existingTicketId} onChange={event => setExistingTicketId(event.target.value)} disabled={busy || !state || state.pending} />
        </label>
        <button type="button" className="secondary-button" disabled={busy || !state || state.pending || !/^[1-9][0-9]*$/.test(existingTicketId.trim())} onClick={() => void linkTicket()}>Bestaand ticket koppelen</button>
        <p>Een bestaand ticketnummer kun je al vóór klantakkoord koppelen.</p>
      </div> : null}
      <label><span className="input-label">Billing order (verkooporder)</span><select className="input" value={orderId} onChange={event => setOrderId(event.target.value)} disabled={busy || !canManage || !state?.orders.length}>
        <option value="">Selecteer de aangemaakte order</option>
        {state?.orders.map(order => <option key={order.orderId} value={order.orderId}>{order.orderId} — {order.reference}</option>)}
      </select></label>
      {state && !state.orders.length ? <p>Maak eerst de verkooporders hierboven aan. Daarna kun je de verkooporder aan dit ticket koppelen.</p> : null}
      {state?.pending ? <p>Een eerdere ticketaanmaak is nog niet bevestigd. Controleer Troublefree; opnieuw proberen kan na vijf minuten.</p> : null}
      {!accepted ? <p>De klant moet eerst akkoord geven voordat je het ticket kunt aanmaken.</p> : null}
      {canManage ? <TicketEmployeeSelect employees={state?.employees ?? []} value={employee} disabled={busy || !state} onChange={setEmployee} /> : null}
      <button type="button" className="primary-button" disabled={!canManage || !accepted || !state?.relationId || !orderId || !employee || busy} onClick={() => void createTicket()}>{busy ? "Aanmaken..." : state?.pending ? "Ticket opnieuw aanmaken" : "Implementatie ticket aanmaken"}</button>
    </>}
    {state?.ticketId && canManage ? <button type="button" className="secondary-button" disabled={busy} onClick={() => void unlinkTicket()}>Ticket ontkoppelen</button> : null}
    <button type="button" className="secondary-button" disabled={busy} onClick={() => setRevision(value => value + 1)}>Status vernieuwen</button>
    {message ? <p role="status">{message}</p> : null}
  </section>;
}
