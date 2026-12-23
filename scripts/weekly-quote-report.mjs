import { quoteCell } from './weekly-quote-lines.mjs';

const TIME_ZONE = 'Europe/Amsterdam';
export const REPORT_RECIPIENTS = ['martijn@troublefree.nl', 'jesper@smarttrade.nl'];
export const REPORT_QUERY = `
with period as (
  select date_trunc('week', $1::timestamptz at time zone 'Europe/Amsterdam') as end_local
), bounds as (
  select (end_local - interval '1 week') at time zone 'Europe/Amsterdam' as starts_at,
         end_local at time zone 'Europe/Amsterdam' as ends_at from period
)
select d.*, coalesce(nullif(btrim(p.full_name), ''), p.email, d.sales_name, '-') as consultant_name,
       b.starts_at, b.ends_at,
       d.created_at >= b.starts_at and d.created_at < b.ends_at as is_new,
       d.accepted_at >= b.starts_at and d.accepted_at < b.ends_at
         and not d.without_customer_approval and not d.manually_recorded as is_approved,
       d.accepted_at >= b.starts_at and d.accepted_at < b.ends_at
         and d.manually_recorded as is_manual,
       d.accepted_at >= b.starts_at and d.accepted_at < b.ends_at
         and d.without_customer_approval as is_forwarded
from (
  select original.*, (
    coalesce(original.accepted_by_name, '') like 'Zonder akkoord doorgezet%'
    or exists (
      select 1 from public.app_settings s
      where s.key like 'deal-telephone-approval:%'
        and s.payload->>'dealId' = original.id::text
        and s.payload->>'method' in ('without_approval', 'telephone_override')
        and (s.payload->>'recordedAt')::timestamptz = original.accepted_at
    )
  ) as without_customer_approval,
  coalesce(original.accepted_by_name, '') like 'Handmatig akkoord vastgelegd door %' as manually_recorded
  from public.deals original
) d
left join public.profiles p on p.id = d.user_id
cross join bounds b
where d.archived_at is null
   or (d.created_at >= b.starts_at and d.created_at < b.ends_at)
   or (d.accepted_at >= b.starts_at and d.accepted_at < b.ends_at)
order by d.created_at, d.id`;

const date = value => new Intl.DateTimeFormat('nl-NL', {timeZone: TIME_ZONE, dateStyle: 'short'}).format(new Date(value));
const html = value => String(value ?? '-').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const euro = value => value == null ? '-' : new Intl.NumberFormat('nl-NL', {style:'currency',currency:'EUR'}).format(Number(value));
export function reportWeek(now = new Date()) {
  const local = new Intl.DateTimeFormat('en-CA', {timeZone:TIME_ZONE,year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
  const day = new Date(`${local}T12:00:00Z`);
  day.setUTCDate(day.getUTCDate() - ((day.getUTCDay()+6)%7));
  return day.toISOString().slice(0,10);
}
export function quoteStatus(deal, now = new Date()) {
  const recorder = String(deal.accepted_by_name || '');
  let status = deal.accepted_at
    ? deal.without_customer_approval || recorder.startsWith('Zonder akkoord doorgezet')
      ? 'Zonder klantakkoord doorgezet'
      : recorder.startsWith('Handmatig akkoord vastgelegd door ') ? 'Handmatig akkoord vastgelegd' : 'Klant akkoord'
    : !deal.approval_requested_at ? 'Nog geen akkoord gevraagd'
    : deal.approval_expires_at && new Date(deal.approval_expires_at) <= now ? 'Akkoordtermijn verlopen' : 'Wacht op klantakkoord';
  return status + (deal.archived_at ? ' (gearchiveerd)' : '');
}
function isNewAndApproved(deal) {
  return deal.is_new && (deal.is_approved || deal.is_manual);
}
export function buildQuoteReport(deals, now = new Date()) {
  const end = reportWeek(now);
  const start = new Date(`${end}T12:00:00Z`); start.setUTCDate(start.getUTCDate()-7);
  const last = new Date(`${end}T12:00:00Z`); last.setUTCDate(last.getUTCDate()-1);
  const period = `${date(start)} t/m ${date(last)}`;
  const fresh = deals.filter(d=>d.is_new && !isNewAndApproved(d));
  const approved = deals.filter(d=>d.is_approved);
  const manual = deals.filter(d=>d.is_manual);
  const forwarded = deals.filter(d=>d.is_forwarded);
  const open = deals.filter(d=>!d.archived_at && !isNewAndApproved(d));
  const intro = `Nieuwe offertes en offertes die afgelopen week goedgekeurd zijn (${period}): ${fresh.length} nieuwe offertes en ${approved.length} goedgekeurde offertes; daarnaast ${forwarded.length} offertes die zonder klantakkoord zijn doorgezet. Hieronder staan per offerte de klant, offertetitel en alle offerteregels, consultant, bedrag, datum en huidige status.`;
  const columns = ['Klant','Module / titel offerte','Consultant','Bedrag','Datum','Huidige status'];
  const section = (title, items, dateField) => {
    const rows = items.map(d=>[
      d.customer_name || '-', quoteCell(d), d.consultant_name || '-',
      `${euro(d.monthly_total)} per maand; ${euro(d.implementation_total)} eenmalig${d.include_vat ? ' (incl. btw)' : ' (excl. btw)'}`,
      date(d[dateField]), quoteStatus(d, now),
    ]);
    return {
      text: `${title}\n${rows.length ? rows.map(row=>columns.map((col,i)=>`${col}: ${row[i]}`).join('\n')).join('\n\n') : 'Geen offertes in deze categorie.'}`,
      html: `<h2>${html(title)}</h2>${rows.length ? `<table cellpadding="8" cellspacing="0" border="1" style="border-collapse:collapse;border-color:#dbe3ec"><thead><tr>${columns.map(c=>`<th align="left">${html(c)}</th>`).join('')}</tr></thead><tbody>${rows.map(row=>`<tr>${row.map(v=>`<td style="vertical-align:top">${html(v).replace(/\n/g, '<br>')}</td>`).join('')}</tr>`).join('')}</tbody></table>` : '<p>Geen offertes in deze categorie.</p>'}`,
    };
  };
  const sections = [
    section('Nieuwe offertes (aanmaakdatum)',fresh,'created_at'),
    section('Afgelopen week goedgekeurde offertes (akkoorddatum)',approved,'accepted_at'),
    ...(manual.length ? [section('Afgelopen week handmatig vastgelegde akkoorden',manual,'accepted_at')] : []),
    section('Afgelopen week zonder klantakkoord doorgezette offertes (doorzetdatum)',forwarded,'accepted_at'),
    section('Alle openstaande deals (aanmaakdatum)',open,'created_at'),
  ];
  const note = 'Nieuwe offertes zijn gebaseerd op de aanmaakdatum in Sales; dit bevestigt niet dat de offerte is verzonden. Offertes die in dezelfde rapportageweek zijn aangemaakt en goedgekeurd, staan alleen bij de akkoorden. Het overzicht van openstaande deals bevat de overige niet-gearchiveerde deals. Offertes die zonder klantakkoord zijn doorgezet staan apart in het weekoverzicht, op basis van de doorzetdatum.';
  return {subject:`Weekrapportage offertes - ${period}`, text:[intro,...sections.map(s=>s.text),note,'Smart Trade Sales'].join('\n\n'),html:`<div style="font-family:Calibri,Arial,sans-serif;color:#172033"><p>${html(intro)}</p>${sections.map(s=>s.html).join('')}<p>${html(note)}</p><p>Smart Trade Sales</p></div>`};
}

export async function sendWeeklyQuoteReport({pool, dryRun, force, send, now = new Date()}) {
  const week = reportWeek(now);
  const key = `weekly-quote-report:${week}`;
  const {rows:deals} = await pool.query(REPORT_QUERY,[now.toISOString()]);
  const report = buildQuoteReport(deals,now);
  const {rows} = await pool.query('select payload from public.app_settings where key = $1',[key]);
  const sent = force ? [] : [...(rows[0]?.payload?.sentRecipients || [])];
  console.log(`${report.subject}; ontvangers: ${REPORT_RECIPIENTS.join(', ')}; nieuw: ${deals.filter(d=>d.is_new && !isNewAndApproved(d)).length}; akkoord: ${deals.filter(d=>d.is_approved).length}; zonder klantakkoord doorgezet: ${deals.filter(d=>d.is_forwarded).length}; open: ${deals.filter(d=>!d.archived_at && !isNewAndApproved(d)).length}`);
  if (dryRun) return;
  for (const email of REPORT_RECIPIENTS) {
    if (sent.includes(email)) continue;
    await send(email,report);
    sent.push(email);
    await pool.query(`insert into public.app_settings(key,payload,updated_at) values ($1,$2::jsonb,now()) on conflict(key) do update set payload=excluded.payload,updated_at=now()`,[key,JSON.stringify({sentRecipients:sent,week,updatedAt:new Date().toISOString()})]);
    console.log(`Weekrapportage verzonden: ${email}`);
  }
}
