import { MODULES } from '../lib/pricing.ts';
import { getInitialQuoteLayout, isAssetQuoteLayout } from '../lib/quote-layouts.ts';

const list = value => Array.isArray(value) ? value : [];
const number = value => Number.isFinite(Number(value)) ? Math.max(0, Number(value)) : 0;
const count = value => new Intl.NumberFormat('nl-NL').format(number(value));
const text = value => String(value ?? '').trim();
const moduleNames = new Map(MODULES.map(module => [module.key, module.name]));
const portalNames = {facturenBetalen:'Facturen betalen',offertesOrdersMaken:'Offertes en orders maken',offertesInzienGoedkeuren:'Offertes inzien en goedkeuren',assortiment:'Assortiment'};

// Read saved quote selections, without recalculating prices using today's catalog.
export function quoteLines(deal) {
  const inputs = deal.calculator_inputs || {};
  const expansion = list(inputs.assetsExpansion?.lines);
  const assetLayout = expansion.length > 0 && isAssetQuoteLayout(getInitialQuoteLayout(inputs.quoteLayout, expansion, inputs.quoteLayoutManuallySelected));
  const lines = [];
  const add = (qty, label) => { if (number(qty) > 0 && text(label)) lines.push(`${count(qty)}x ${text(label)}`); };
  if (assetLayout) {
    for (const line of expansion) {
      const cadence = {monthly:'per maand',annual:'per jaar',once:'eenmalig'}[line.cadence];
      // Preserve every saved line, including free items and multiline descriptions.
      lines.push(`${count(line.quantity)}x ${text(line.label) || text(line.group)}${cadence ? ` (${cadence})` : ''}${text(line.note) ? ` — ${text(line.note)}` : ''}`);
    }
  } else {
    const pkg = text(deal.package_name || inputs.selectedPackage || deal.package_key);
    if (pkg || number(deal.total_users)) {
      const packageLabel = `Smart Trade ${pkg}`.trim();
      const totalExtra = Math.max(0, number(deal.total_users ?? (1 + number(inputs.extraUsers) + number(inputs.chauffeurExtraUsers))) - 1);
      const chauffeur = Math.min(totalExtra, number(inputs.chauffeurExtraUsers));
      const regular = totalExtra - chauffeur;
      add(1, `${packageLabel} 1ste gebruiker`);
      add(regular, `${packageLabel} Extra gebruiker`);
      add(chauffeur, 'Licentie extra gebruiker (chauffeursmodule)');
      add(inputs.planningAppUsers, 'Planningapp gebruiker');
      if (inputs.includeSupport !== false) {
        add(1, `${packageLabel} Supportcontract 1ste gebruiker`);
        add(regular, `${packageLabel} Supportcontract Extra gebruiker`);
        add(chauffeur, 'Supportcontract extra gebruiker (chauffeursmodule)');
      }
    }
    const modules = list(deal.modules);
    const selections = modules.length ? modules : Object.entries(inputs.quantities || {}).map(([key,qty])=>({key,qty}));
    for (const module of selections) add(module.qty ?? 1, module.name || moduleNames.get(module.key) || module.key);
    const portals = list(inputs.customerPortalOptions);
    if (portals.length) {
      for (const option of portals) add(1, `Klantportaal - ${option.name || portalNames[option.key] || option.key}`);
    } else {
      for (const key of list(inputs.customerPortalOptionKeys)) add(1, `Klantportaal - ${portalNames[key] || key}`);
    }
    const connect = inputs.smartConnectPricing;
    if (connect?.baseTier) {
      add(1, `Smart Connect - ${count(connect.baseTier.connections)} connecties`);
      add(connect.extraConnections, 'Smart Connect extra connectie');
    } else if (number(inputs.smartConnectConnections)) {
      add(1, `Smart Connect - ${count(inputs.smartConnectConnections)} connecties`);
    }
    const administrations = Math.floor(number(inputs.extraAdministrations));
    const names = list(inputs.extraAdministrationNames).slice(0,administrations);
    const administrationLabels = [`Smart Trade ${pkg} extra administratie`];
    if (inputs.includeSupport !== false) administrationLabels.push(`Smart Trade ${pkg} Supportcontract Extra gebruiker`);
    for (const label of administrationLabels) {
      if (names.some(name=>text(name))) {
        for (let index=0; index<administrations; index++) add(1,`${label} (${text(names[index]) || `Administratie ${index+1}`})`);
      } else add(administrations,label);
    }
    if (pkg || number(deal.implementation_total) || number(inputs.implementationDays)) {
      lines.push(`Implementatie${pkg ? ` Smart Trade ${pkg}` : ''}${number(inputs.implementationDays) ? ` — ${count(inputs.implementationDays)} dagen` : ''}`);
    }
  }
  if (inputs.includeTravelCosts !== false && number(inputs.travelCostTotal)) lines.push('Reiskosten');
  for (const line of list(inputs.developmentLines)) {
    if (number(line.hours)) lines.push(`${count(line.hours)} uur — ${text(line.description) || 'Ontwikkeling'}`);
  }
  return lines;
}

export function quoteCell(deal) {
  const lines = quoteLines(deal);
  const title = text(deal.quote_title);
  return [title, ...lines.map(line=>`• ${line}`)].filter(Boolean).join('\n') || text(deal.package_name) || '-';
}
