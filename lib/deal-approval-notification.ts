import { isProtectedAdminEmail } from "@/lib/protected-admin";
import { query } from "@/lib/local-db";
import { sendWithSendmail } from "@/lib/customer-intake-notification";

type QuoteDetails = { packageName?: string | null; totalUsers?: number | null; monthlyTotal?: number | null; implementationTotal?: number | null; modules?: unknown; calculatorInputs?: unknown };

type Notification = { quoteDetails?: QuoteDetails; method?: string; buttonLabel?: string; reason?: string; quoteTitle?: string; dealId: string; customerName: string; acceptedAt: string; name: string; email: string; planning?: { work: string[]; administration?: string; quoteAuthor?: string | null } };
const manualMethods = new Set(["manual", "telephone_override", "telephone", "without_approval"]);

function quoteDetailText(details: QuoteDetails | undefined): string[] {
  if (!details) return [];
  const object = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  const rows = (value: unknown) => Array.isArray(value) ? value.map(object) : [];
  const number = (value: unknown) => Number.isFinite(Number(value)) ? Number(value) : 0;
  const money = (value: unknown) => new Intl.NumberFormat("nl-NL", { style: "currency", currency: "EUR" }).format(number(value));
  const inputs = object(details.calculatorInputs);
  const expansion = object(inputs.assetsExpansion);
  const lines = rows(expansion.lines);
  const text = ["", "Offerteregels (bedragen excl. btw):"];
  if (expansion.administrationName) text.push(`Administratie: ${expansion.administrationName}`);
  if (lines.length) {
    for (const line of lines) {
      const period = line.cadence === "monthly" ? "per maand" : line.cadence === "annual" ? "per jaar" : "eenmalig";
      text.push(`- ${number(line.quantity)}x ${line.label || line.group || "Offerteregel"}: ${money(line.amount)} ${period} (regeltotaal)`);
    }
  } else {
    text.push(`Pakket: ${details.packageName || "Onbekend"} | ${number(details.totalUsers)} gebruikers`);
    for (const item of rows(details.modules)) text.push(`- ${number(item.qty)}x ${item.name}: ${money(item.total)} per maand (modulebedrag vóór eventuele pakketinclusie)`);
    for (const option of rows(inputs.customerPortalOptions)) text.push(`- 1x ${option.name}: ${money(option.monthlyPrice)} per maand`);
    if (number(inputs.extraAdministrations)) text.push(`- ${number(inputs.extraAdministrations)}x Extra administratie`);
    if (number(inputs.smartConnectConnections)) text.push(`- ${number(inputs.smartConnectConnections)}x Smart Connect koppeling`);
    if (number(inputs.chauffeurExtraUsers)) text.push(`- ${number(inputs.chauffeurExtraUsers)}x Chauffeursgebruiker (onderdeel van het gebruikersaantal)`);
    if (number(inputs.planningAppUsers)) text.push(`- ${number(inputs.planningAppUsers)}x Planningapp gebruiker`);
    if (inputs.includeSupport !== false) text.push("- Supportcontract");
    const implementation = number(details.implementationTotal) - (inputs.includeTravelCosts ? number(inputs.travelCostTotal) : 0);
    if (implementation) text.push(`- Implementatie en setup: ${money(implementation)} eenmalig`);
  }
  if (inputs.includeTravelCosts && number(inputs.travelCostTotal)) text.push(`- Reiskosten: ${money(inputs.travelCostTotal)} eenmalig`);
  let developmentTotal = 0;
  const rate = Math.max(0, number(inputs.developmentHourlyRate) || 135);
  for (const line of rows(inputs.developmentLines)) {
    const hours = Math.max(0, number(line.hours));
    if (!hours) continue;
    developmentTotal += hours * rate;
    text.push(`- ${hours.toLocaleString("nl-NL")} uur ${String(line.description || "Ontwikkelwerk").trim() || "Ontwikkelwerk"}: ${money(hours * rate)} eenmalig`);
  }
  text.push("", `Totaal per maand: ${money(details.monthlyTotal)}`);
  const annual = lines.filter(line => line.cadence === "annual").reduce((sum, line) => sum + number(line.amount), 0);
  if (annual) text.push(`Totaal per jaar: ${money(annual)}`);
  text.push(`Totaal eenmalig: ${money(number(details.implementationTotal) + developmentTotal)}`);
  return text;
}

export function approvalNotificationMessage(input: Notification, recipient: string, sender: string) {
  const url = new URL(`/deals/${encodeURIComponent(input.dealId)}`, process.env.SALES_PUBLIC_URL || "https://sales.troublefree.nl").toString();
  const date = new Intl.DateTimeFormat("nl-NL", { dateStyle: "long", timeStyle: "short", timeZone: "Europe/Amsterdam" }).format(new Date(input.acceptedAt));
  const override = input.method === "telephone_override" || input.method === "without_approval";
  const manual = manualMethods.has(input.method || "");
  const heading = input.method === "manual" ? "Handmatig akkoord vastgelegd" : override ? "Doorgaan zonder akkoord van de klant" : input.method === "telephone" ? "Telefonisch akkoord vastgelegd" : "Klant akkoord met offerte";
  const buttonLabel = input.buttonLabel || (input.method === "manual" ? "Handmatig akkoord vastleggen" : input.method === "without_approval" ? "Zonder akkoord doorzetten" : "Telefonisch akkoord vastleggen");
  const subject = input.planning ? "Werkzaamheden inplannen" : input.method === "manual" ? "Handmatig akkoord" : override ? "Zonder klantakkoord" : "Offerte akkoord";
  const content = (input.planning ? [
    "Hoi Planning,", "",
    "Willen jullie de onderstaande werkzaamheden inplannen?", "",
    `Klant: ${input.customerName || "Onbekende klant"}`,
    ...(input.planning.administration ? [`Administratie: ${input.planning.administration}`] : []),
    `Offerte: ${input.quoteTitle || "Offerte Smart Trade"}`,
    `Medewerker: ${input.planning.quoteAuthor || "Onbekend"}`,
    `Status: ${heading}`,
    `Vastgelegd op: ${date}`,
    "", "Werkzaamheden:", ...input.planning.work, "", `Bekijk de deal: ${url}`,
    "", "Alvast bedankt!", "", "Groet,", "Smart Trade Sales",
  ] : [heading, "", `Klant: ${input.customerName || "Onbekende klant"}`, `Naam: ${input.name}`, `E-mailadres: ${input.email}`, `Vastgelegd op: ${date}`, ...(manual ? [`Gebruikte knop: ${buttonLabel}`, `Offerte: ${input.quoteTitle || ""}`, ...quoteDetailText(input.quoteDetails), "", `Reden: ${input.reason || ""}`] : []), "", `Bekijk de deal: ${url}`]).join("\n");
  return [
    `From: Smart Trade Sales <${sender}>`, `To: ${recipient}`,
    `Subject: =?UTF-8?B?${Buffer.from(`${subject} - ${input.customerName || "klant"}`).toString("base64")}?=`,
    `Date: ${new Date().toUTCString()}`, "MIME-Version: 1.0",
    'Content-Type: text/plain; charset="UTF-8"', "Content-Transfer-Encoding: base64", "",
    Buffer.from(content).toString("base64").match(/.{1,76}/g)?.join("\r\n") || "", "",
  ].join("\r\n");
}

export async function deliverPendingApprovalNotifications(onlyKey: string | null = null) {
  const recipient = (process.env.SALES_DEAL_APPROVAL_NOTIFICATION_EMAIL || process.env.SALES_DEAL_ACTIVITY_NOTIFICATION_EMAIL || "erik@smarttrade.nl").trim();
  const sender = (process.env.SALES_NOTIFICATION_FROM_EMAIL || "notifications@sales.troublefree.nl").trim();
  if (![recipient, sender].every(value => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value))) throw new Error("Ongeldig e-mailadres voor akkoordmeldingen.");
  const { rows } = await query<{ key: string }>(
    `select key from public.app_settings where key like 'deal-approval-notification:%'
     and ($1::text is null or key = $1)
     and (payload->>'status' in ('pending', 'failed') or (payload->>'status' = 'sending' and updated_at < now() - interval '5 minutes'))
     order by updated_at limit 10`, [onlyKey],
  );
  let sent = 0;
  let failed = 0;
  for (const row of rows) {
    const claim = await query<{ payload: Notification }>(
      `update public.app_settings set payload = payload || '{"status":"sending"}'::jsonb, updated_at = now()
       where key = $1 and (payload->>'status' in ('pending', 'failed') or (payload->>'status' = 'sending' and updated_at < now() - interval '5 minutes')) returning payload`, [row.key],
    );
    if (!claim.rows[0]) continue;
    const notification = claim.rows[0].payload;
    const manual = !notification.planning && manualMethods.has(notification.method || "");
    if (manual && isProtectedAdminEmail(notification.email)) {
      await query(`update public.app_settings set payload = (payload - 'error') || '{"status":"suppressed"}'::jsonb, updated_at = now() where key = $1`, [row.key]);
      continue;
    }
    try {
      const to = notification.planning ? "planning@troublefree.nl" : manual ? "Jesper@smarttrade.nl" : recipient;
      if (notification.planning) {
        const { rows: authors } = await query<{ name: string | null }>(
          `select coalesce(
             (select nullif(btrim(a.actor_name), '') from public.audit_log a
              where a.entity_type = 'deals' and a.entity_id = d.id::text
                and a.action = 'insert' and a.actor_id is not null
              order by a.id asc limit 1),
             nullif(btrim(d.sales_name), ''),
             nullif(btrim(p.full_name), ''),
             nullif(split_part(p.email, '@', 1), '')
           ) as name
           from public.deals d left join public.profiles p on p.id = d.user_id
           where d.id = $1`, [notification.dealId],
        );
        notification.planning.quoteAuthor = authors[0]?.name;
      }
      await sendWithSendmail(process.env.SALES_SENDMAIL_PATH || "/usr/sbin/sendmail", sender, approvalNotificationMessage(notification, to, sender));
      await query(`update public.app_settings set payload = (payload - 'error') || '{"status":"sent"}'::jsonb, updated_at = now() where key = $1`, [row.key]);
      sent++;
    } catch (error) {
      failed++;
      await query(`update public.app_settings set payload = payload || $2::jsonb, updated_at = now() where key = $1`, [row.key, JSON.stringify({ status: "failed", error: error instanceof Error ? error.message : "Mail verzenden mislukt" })]);
    }
  }
  return { sent, failed };
}
