const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const pdfJsRoot = path.dirname(require.resolve('pdfjs-dist/package.json'));
const standardFontDataUrl = path.join(pdfJsRoot, 'standard_fonts') + path.sep;

async function parsePdf(bytes) {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const loadingTask = getDocument({ data: new Uint8Array(bytes), standardFontDataUrl, stopAtErrors: true });
  try {
    const pdf = await loadingTask.promise;
    const pages = [];
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      const { items } = await page.getTextContent();
      const text = items.filter(item => 'str' in item).map(item => item.str).join(' ');
      pages.push(text.replace(/\s+/g, ' ').trim());
    }
    return { text: pages.join('\n'), numpages: pdf.numPages };
  } finally {
    await loadingTask.destroy();
  }
}

const cache = new Map();
function load(file) {
  const absolute = path.resolve(file);
  if (cache.has(absolute)) return cache.get(absolute).exports;
  const module = { exports: {} }; cache.set(absolute, module);
  const source = ts.transpileModule(fs.readFileSync(absolute, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
  new Function('module', 'exports', 'require', source)(module, module.exports, name => name.startsWith('@/') ? load(name.slice(2) + '.ts') : require(name));
  return module.exports;
}
const { isMiscellaneousOnly } = load('lib/asset-expansions.ts');
const miscellaneous = { group: 'Diversen', label: 'Aanpassen orderformulier', miscellaneousKind: 'consultancy', cadence: 'once', quantity: 1, amount: 125 };
test('only populated miscellaneous selections use the miscellaneous layout', () => {
  assert.equal(isMiscellaneousOnly(), false);
  assert.equal(isMiscellaneousOnly([miscellaneous]), true);
  assert.equal(isMiscellaneousOnly([{ ...miscellaneous, amount: 0 }]), true);
  assert.equal(isMiscellaneousOnly([miscellaneous, { ...miscellaneous, group: 'Modules' }]), false);
});
test('automatic miscellaneous layout omits comparisons while explicit expansions retain them', async () => {
  const { createQuotePdfFile } = load('lib/pdf.ts');
  const input = {
    quoteTitle: 'Uitbreidingen Zee van Hout en meer BV', customerName: 'Zee van Hout en meer BV', contactName: 'Test', salesName: 'Test Consultant',
    includeVat: false, totalUsers: 0, selectedModules: [], quoteLayout: 'assets-expansion',
    result: { name: 'Basic', key: 'basic', implementationAfterAdjustment: 125 },
    assetsExpansion: { lines: [miscellaneous], guidanceText: 'Aanpassing volgens de besproken wensen.', priceComparison: { currentMonthly: 605.45, newMonthly: 605.45, currentAnnual: 0, newAnnual: 0, source: 'contracts', currentPackageMonthly: 605.45, currentCustomerPortalMonthly: 0, currentSmartConnectMonthly: 0 } },
  };
  const { getInitialQuoteLayout } = load('lib/quote-layouts.ts');
  const file = await createQuotePdfFile({ ...input, quoteLayout: getInitialQuoteLayout(input.quoteLayout, input.assetsExpansion.lines) });
  const bytes = await file.arrayBuffer();
  if (process.env.QUOTE_PREVIEW_PATH) fs.writeFileSync(process.env.QUOTE_PREVIEW_PATH, new Uint8Array(bytes));
  const { text, numpages } = await parsePdf(bytes);
  assert.equal(numpages, 1, 'short miscellaneous quotes should not create a signature page');
  assert.match(text, /Met vriendelijke groet/);
  assert.match(text, /Test Consultant/);
  assert.doesNotMatch(text, /Werkdagen|consultant@example.test|612345678|De inhoud van dit bericht|Troublefree B.V./);
  assert.match(file.name, /offerte-diversen.pdf$/);
  for (const value of ['Diversen', 'Zee van Hout en meer BV', 'Aanpassen orderformulier', '125,00', 'Aanpassing volgens']) assert.ok(text.includes(value), value);
  for (const value of ['Uitbreidingen', 'Huidige prijsopbouw', 'Prijsvergelijking', '605,45', 'Functionaliteiten / pakketkeuze']) assert.ok(!text.includes(value), value);
  const mixed = await createQuotePdfFile({ ...input, assetsExpansion: { ...input.assetsExpansion, lines: [miscellaneous, { group: 'Modules', label: 'Extra module', cadence: 'monthly', quantity: 1, amount: 20 }] } });
  const mixedText = (await parsePdf(await mixed.arrayBuffer())).text;
  assert.match(mixedText, /Huidige prijsopbouw/); assert.match(mixedText, /Prijsvergelijking/);
  assert.match(mixedText, /De inhoud van dit bericht/);
});

test('quote layouts expose separate buttons and auto-select miscellaneous for new and existing deals', () => {
  const { QUOTE_LAYOUTS, getInitialQuoteLayout, normalizeQuoteLayout, isAssetQuoteLayout } = load('lib/quote-layouts.ts');
  assert.equal(QUOTE_LAYOUTS.find(layout => layout.key === 'assets-expansion').name, 'Uitbreidingen');
  assert.equal(QUOTE_LAYOUTS.find(layout => layout.key === 'miscellaneous').name, 'Diversen');
  assert.equal(getInitialQuoteLayout('assets-expansion', [miscellaneous]), 'miscellaneous');
  assert.equal(getInitialQuoteLayout('standard', [miscellaneous]), 'miscellaneous');
  assert.equal(getInitialQuoteLayout('miscellaneous', [miscellaneous]), 'miscellaneous');
  assert.equal(normalizeQuoteLayout('miscellaneous'), 'miscellaneous');
  assert.equal(getInitialQuoteLayout('assets-expansion', [miscellaneous, { group: 'Modules' }]), 'assets-expansion');
  assert.equal(getInitialQuoteLayout('assets-expansion', []), 'assets-expansion');
  assert.equal(getInitialQuoteLayout('standard'), 'standard');
  assert.equal(getInitialQuoteLayout('assets-expansion', [miscellaneous], true), 'assets-expansion');
  assert.equal(getInitialQuoteLayout('miscellaneous', [miscellaneous], true), 'miscellaneous');
  for (const key of ['assets-expansion', 'miscellaneous']) assert.equal(isAssetQuoteLayout(key), true);
  for (const key of ['standard', 'compact', undefined]) assert.equal(isAssetQuoteLayout(key), false);
});
test('explicit miscellaneous layout retains all quoted costs and omits subscription pricing', async () => {
  const { createQuotePdfFile } = load('lib/pdf.ts');
  const file = await createQuotePdfFile({
    quoteTitle: 'Diversen Testbedrijf', customerName: 'Testbedrijf', contactName: 'Test', salesName: 'Test Consultant',
    salesWorkdays: 'ma - di - wo - do - vr', salesEmail: 'consultant@example.test', salesPhone: '+31 612345678',
    includeVat: false, totalUsers: 0, selectedModules: [], quoteLayout: 'miscellaneous',
    result: { name: 'Basic', key: 'basic', implementationAfterAdjustment: 125 },
    assetsExpansion: { lines: [miscellaneous], priceComparison: { currentMonthly: 605.45, newMonthly: 605.45 } },
  });
  const bytes = await file.arrayBuffer();
  if (process.env.QUOTE_PREVIEW_PATH) fs.writeFileSync(process.env.QUOTE_PREVIEW_PATH, new Uint8Array(bytes));
  const { text, numpages } = await parsePdf(bytes);
  assert.equal(numpages, 1, 'short miscellaneous quotes should not create a signature page');
  assert.match(text, /Met vriendelijke groet/);
  assert.match(text, /Test Consultant/);
  assert.doesNotMatch(text, /Werkdagen|consultant@example.test|612345678|De inhoud van dit bericht|Troublefree B.V./);
  assert.match(file.name, /offerte-diversen.pdf$/);
  assert.match(text, /Layout: Diversen/);
  assert.match(text, /Aanpassen orderformulier/);
  assert.match(text, /125,00/);
  assert.doesNotMatch(text, /Huidige prijsopbouw|Prijsvergelijking|Functionaliteiten \/ pakketkeuze/);
});

test('choosing Uitbreidingen keeps the full quote even when all lines are miscellaneous', async () => {
  const { createQuotePdfFile } = load('lib/pdf.ts');
  const file = await createQuotePdfFile({
    quoteTitle: 'Uitbreidingen Testbedrijf', customerName: 'Testbedrijf', contactName: 'Test', salesName: 'Test Consultant',
    salesWorkdays: 'ma - di - wo - do - vr', salesEmail: 'consultant@example.test', salesPhone: '+31 612345678',
    includeVat: false, totalUsers: 0, selectedModules: [], quoteLayout: 'assets-expansion',
    result: { name: 'Basic', key: 'basic', implementationAfterAdjustment: 125 },
    assetsExpansion: { lines: [miscellaneous], guidanceText: 'Aanpassing volgens de besproken wensen.', priceComparison: { currentMonthly: 605.45, newMonthly: 605.45, currentAnnual: 0, newAnnual: 0, source: 'contracts', currentPackageMonthly: 605.45, currentCustomerPortalMonthly: 0, currentSmartConnectMonthly: 0 } },
  });
  const { text } = await parsePdf(await file.arrayBuffer());
  assert.match(file.name, /offerte-uitbreiding.pdf$/);
  for (const value of ['Uitbreidingen', 'Huidige prijsopbouw', 'Prijsvergelijking', '605,45', 'Aanpassing volgens', 'Werkdagen', 'consultant@example.test', '612345678', 'De inhoud van dit bericht', 'Troublefree B.V.']) assert.ok(text.includes(value), value);
  assert.doesNotMatch(text, /Layout: Diversen/);
});

test('Teams installation precedes the closing only for remote module quotes without travel', async () => {
  const { createQuotePdfFile } = load('lib/pdf.ts');
  const remote = { key: 'mailchimp', name: 'Mailchimp', qty: 1, monthlyPrice: 30, total: 30, requiresTravel: false };
  const onsite = { ...remote, key: 'kassa', name: 'Kassa', requiresTravel: true };
  const setup = { group: 'Implementatie', label: 'Implementatie Mailchimp', moduleKey: remote.key, quantity: 1, amount: 385, cadence: 'once', requiresTravel: false };
  async function render(overrides) {
    const file = await createQuotePdfFile({
      quoteTitle: 'Uitbreidingen', customerName: 'Testbedrijf', contactName: 'Test', salesName: 'Test Consultant',
      includeVat: false, totalUsers: 1, selectedModules: [remote], quoteLayout: 'assets-expansion',
      result: { name: 'Basic', key: 'basic', implementationAfterAdjustment: 385 },
      includeTravelCosts: false, travelCostTotal: 0, assetsExpansion: { lines: [setup] }, ...overrides,
    });
    return (await parsePdf(await file.arrayBuffer())).text.replace(/\s+/g, ' ');
  }
  const expected = 'Installatie De installatie vindt standaard plaats via Microsoft Teams. Indien u de voorkeur geeft aan installatie door een consultant op locatie, dan worden hiervoor additionele reiskosten in rekening gebracht.';
  for (const overrides of [{}, {quoteLayout:'compact', assetsExpansion:null}, {quoteLayout:'standard', assetsExpansion:null}]) {
    const text = await render(overrides);
    assert.ok(text.includes(expected), text);
    assert.ok(text.indexOf(expected) < text.indexOf('Tot slot'));
    assert.doesNotMatch(text, /Reiskosten worden separaat/);
  }
  for (const overrides of [
    { selectedModules: [remote, onsite] }, { includeTravelCosts: true }, { travelCostTotal: 75 },
    { extraTravelVisits: 1 }, { assetsExpansion: { lines: [setup, {...setup, requiresTravel: true}] } },
    { selectedModules: [], assetsExpansion: { lines: [miscellaneous] } },
  ]) assert.doesNotMatch(await render(overrides), /standaard plaats via Microsoft Teams/);
  const withTravel = await render({ includeTravelCosts: true, travelCostTotal: 75 });
  assert.match(withTravel, /Reiskosten/);
  assert.doesNotMatch(withTravel, /standaard plaats via Microsoft Teams/);
});
