export const AUDIT_ENTITY_LABELS: Record<string, string> = {
  profiles: "Gebruikers", app_sessions: "Sessies", deals: "Deals", deal_attachments: "Dealbijlagen",
  implementations: "Implementaties", deal_asset_creations: "Assets", implementation_appointments: "Afspraken",
  implementation_customer_files: "Klantbestanden", customer_intakes: "Klantformulieren", deal_approvals: "Offerteakkoorden",
  worldline_projects: "Pin-projecten", worldline_documents: "Pin-documenten", worldline_return_pin_forms: "Retourpinnen",
  app_settings: "Instellingen",
};
export const AUDIT_ACTION_LABELS: Record<string, string> = {
  archive: "Gearchiveerd", restore: "Teruggezet uit archief",
  telephone_approval: "Telefonisch akkoord vastgelegd", manual_approval: "Handmatig akkoord vastgelegd", insert: "Aangemaakt", update: "Gewijzigd", delete: "Verwijderd", login: "Ingelogd", session_end: "Sessie beëindigd",
};
export const AUDIT_FIELD_LABELS: Record<string, string> = {
  telephone_approval_reason: "Reden", approval_button: "Gebruikte knop", approval_method: "Akkoordregistratie", customer_name: "Klantnaam", quote_title: "Offertetitel", contact_name: "Contactpersoon", customer_email: "E-mailadres klant",
  status: "Status", role: "Rol", full_name: "Naam", email: "E-mailadres", job_title: "Functie", workdays: "Werkdagen", mobile_phone: "Mobiel nummer",
  employee_relation_id: "Medewerker-ID", password_hash: "Wachtwoord", two_factor_secret: "2FA-geheim", two_factor_enabled: "2FA ingeschakeld",
  must_set_password: "Wachtwoord instellen verplicht", notes: "Notities", calculator_inputs: "Offerte-instellingen", modules: "Modules",
  monthly_total: "Maandbedrag", implementation_total: "Eenmalig bedrag", contract_value: "Contractwaarde", package_name: "Pakket",
  archived_at: "Archivering", accepted_at: "Akkoorddatum", assigned_consultant_name: "Consultant", assigned_consultant_id: "Consultant",
  implementation_start_date: "Startdatum", planned_go_live_date: "Geplande livegang", actual_go_live_date: "Livegang", progress: "Voortgang",
  payload: "Instelling", file_name: "Bestandsnaam", file_size: "Bestandsgrootte", send_with_quote: "Meesturen met offerte",
  form_data: "Formuliergegevens", data: "Gegevens", administration_name: "Administratienaam", financial_package: "Financieel pakket",
};
export type AuditLogEntry = {
  id: string; created_at: string; actor_name: string; actor_email: string | null;
  action: string; entity_type: string; entity_id: string; entity_label: string;
  changed_fields: string[]; changes: Record<string, { before: unknown; after: unknown }>;
};
