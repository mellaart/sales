"use client";

import type { TicketEmployee } from "@/lib/implementation-ticket-creation";

export default function TicketEmployeeSelect({ employees, value, disabled, onChange }: {
  employees: TicketEmployee[];
  value: string;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  return <label className="input-wrap">
    <span className="input-label">Medewerker</span>
    <select className="input" required value={value} disabled={disabled || !employees.length}
      onChange={event => onChange(event.target.value)}>
      <option value="">{disabled || employees.length ? "Selecteer een medewerker" : "Vul eerst een medewerker relatie-ID in bij Admin"}</option>
      {employees.map(employee => <option key={employee.id} value={employee.id}>{employee.name}</option>)}
    </select>
  </label>;
}
