const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const compile = source => ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
function load(file) {
  const m = { exports: {} };
  new Function('module', 'exports', 'require', compile(fs.readFileSync(file, 'utf8')))(m, m.exports,
    name => load(path.resolve(path.dirname(file), name + '.ts')));
  return m.exports;
}
const pricing = load('lib/pricing.ts');
const dependencies = { ...pricing, ...load('lib/inspection-administrations.ts'), ...load('lib/asset-administrations.ts') };
const source = fs.readFileSync('components/assets-dashboard-current.tsx', 'utf8');
const helpers = source.slice(source.indexOf('const SMART_TRADE_ASSET_PREFIX'), source.indexOf('export default function AssetsDashboardCurrent'));
const { getRelationCurrentPrices: calculate, getScheduledModuleDates, getVisibleAssets, getVisibleFutureAssets, getScheduledSupportDate } = new Function(
  ...Object.keys(dependencies),
  compile(helpers) + '\nreturn { getRelationCurrentPrices, getScheduledModuleDates, getVisibleAssets, getVisibleFutureAssets, getScheduledSupportDate };',
)(...Object.values(dependencies));
const pkg = (name, first, extra, support, supportExtra, includedModules) => ({ name, key: name.toLowerCase(), licenseFirst: first, licenseExtra: extra, supportFirst: support, supportExtra, includedModules });
const config = {
  packages: [pkg('Basic', 100, 10, 20, 2, 0), pkg('Premium', 200, 20, 40, 4, 1)],
  modules: [{ key: 'kassa', name: 'Kassa', monthlyPrice: 15 }, { key: 'suiteMkb', name: 'Suite MKB koppeling', monthlyPrice: 30 }],
  customerPortalOptions: [{ key: 'portal', name: 'Klantportaal', monthlyPrice: 25 }],
  smartConnectTiers: [{ connections: 1, monthlyPrice: 8 }], smartConnectExtraConnectionPrice: 3,
  serviceCostOptions: [{ key: 'ccv', annualPrice: 50 }],
};
let id = 0;
const asset = (name, quantity = 1, extra = {}) => ({ id: String(++id), name, quantity, modules: [], ...extra });
const alpha = [asset('Smart Trade Basic licentie (Alpha)'), asset('Smart Trade Basic licentie extra gebruiker (Alpha)', 2), asset('Smart Trade Basic support (Alpha)'), asset('Smart Trade Basic module - Kassa (Alpha)'), asset('Smart Trade Basic Klantportaal (Alpha)'), asset('Smart Trade Basic connect (Alpha)', 2, { assetClass: 'Smart Connect 1' })];
const beta = [asset('Smart Trade Premium licentie (Beta)'), asset('Smart Trade Premium licentie extra gebruiker (Beta)', 1), asset('Smart Trade Premium module - Suite MKB koppeling (Beta)'), asset('Smart Trade Premium Klantportaal (Beta)'), asset('Smart Trade Premium connect (Beta)', 1, { assetClass: 'Smart Connect 2' })];
const shared = [asset('CCV servicekosten', 3), asset('Smart Trade connect', 1, { assetClass: 'Smart Connect 1' })];
const all = [...alpha, ...beta, ...shared];
test('scheduled base support uses its own start date and excludes extra-user support', () => {
  const extraUser = asset('Smart Trade Enterprise supportcontract extra gebruiker (Alpha)', 1, { futureStartDate: '2027-01-01' });
  const base = asset('Smart Trade Enterprise supportcontract (Alpha) (2)', 1, { futureStartDate: '2027-02-01' });
  assert.equal(getScheduledSupportDate(getVisibleFutureAssets([extraUser])), null);
  assert.equal(getScheduledSupportDate(getVisibleFutureAssets([extraUser, base])), '2027-02-01');
});
test('the overview includes Smart Trade and service costs while excluding unrelated current and future assets', () => {
  const active = [
    asset('Smart Trade Basic licentie (Alpha)'),
    asset('Smart Trade Premium licentie (Alpha)'),
    asset('Smart Trade connect (Alpha)'),
    asset('CCV servicekosten'),
    asset('YOMANI', 1, { assetClassId: '401' }),
    asset('Printspooler'),
    asset('Hosting pakket'),
  ];
  assert.deepEqual(getVisibleAssets(active).map(a => a.name), [
    'CCV servicekosten', 'Smart Trade connect (Alpha)', 'Smart Trade Premium licentie (Alpha)', 'YOMANI',
  ]);
  const future = [
    asset('Smart Trade Enterprise licentie (Alpha)', 1, { futureStartDate: '2027-07-01' }),
    asset('Smart Trade Premium module - Ticketing (Alpha)', 1, { futureStartDate: '2027-03-01' }),
    asset('Toekomstige terminal', 1, { assetClassId: '114', futureStartDate: '2027-04-01' }),
    asset('SSL certificaat', 1, { futureStartDate: '2027-01-01' }),
  ];
  assert.deepEqual(getVisibleFutureAssets([...active, ...future]).map(a => a.name), [
    'Smart Trade Premium module - Ticketing (Alpha)', 'Toekomstige terminal', 'Smart Trade Enterprise licentie (Alpha)',
  ]);
});
test('scheduled module dates use real module assets of the selected administration and exclude active modules', () => {
  const modules = [{ key: 'ticketing', name: 'Ticketing' }, { key: 'hoveniersapp', name: 'Planningsapp' }];
  const scheduled = (name, futureStartDate) => asset(name, 1, { futureStartDate });
  const rows = [
    ...alpha, ...beta,
    scheduled('Smart Trade Basic module - Planningsapp (Alpha)', '2027-08-01'),
    scheduled('Smart Trade Basic licentie Planningsapp gebruiker (Alpha)', '2027-02-01'),
    scheduled('Smart Trade Basic module - Planningsapp (Alpha)', '2027-07-01'),
    scheduled('Smart Trade Basic module - Ticketing (Alpha)', '2027-01-01'),
    scheduled('Smart Trade Premium module - Planningsapp (Beta)', '2027-05-01'),
  ];
  assert.deepEqual(
    [...getScheduledModuleDates(dependencies.getAdministrationAssets(rows, 'Alpha'), modules, ['ticketing'])],
    [['hoveniersapp', '2027-07-01']],
  );
  assert.deepEqual(
    [...getScheduledModuleDates(dependencies.getAdministrationAssets(rows, 'Beta'), modules, [])],
    [['hoveniersapp', '2027-05-01']],
  );
});
test('sums different packages, users, support, included modules, portals, connections and shared annual charges', () => {
  assert.deepEqual(calculate(all, config), { packageMonthly: 379, customerPortalMonthly: 50, smartConnectMonthly: 35, monthly: 464, annual: 150, source: 'catalog' });
});
test('a newer package in one administration does not hide another administration', () => {
  const rows = [...all, asset('Smart Trade Basic licentie (Beta)')];
  assert.equal(calculate(rows, config).packageMonthly, 259);
});
test('case variants do not count an administration twice', () => {
  assert.deepEqual(calculate(all.map(a => ({ ...a, name: a.name.replace('(Alpha)', '(alpha)') })), config), calculate(all, config));
});
test('single administration and empty relations keep consistent totals', () => {
  assert.equal(calculate(alpha, config).monthly, 200);
  assert.deepEqual(calculate([], config), { packageMonthly: 0, customerPortalMonthly: 0, smartConnectMonthly: 0, monthly: 0, annual: 0, source: 'catalog' });
});
test('screen and saved PDF comparison use the relationship totals and add the expansion once', () => {
  const current = calculate(all, config);
  const block = source.slice(source.indexOf('  const currentCompleteMonthly ='), source.indexOf('  const transferHint ='));
  const totals = new Function('relationCurrentPrices', 'assetExpansionTotals', block + '\nreturn {currentCompleteMonthly,newCompleteMonthly,currentCompleteAnnual,newCompleteAnnual};')(current, { monthly: 12, annual: 50 });
  assert.deepEqual(totals, { currentCompleteMonthly: 464, newCompleteMonthly: 476, currentCompleteAnnual: 150, newCompleteAnnual: 200 });
  const payload = source.split('priceComparison: pinQuote ? undefined : ')[1].split(',\n            guidanceText:')[0];
  const finalPrices = {...current, monthly:400, annual:100, source:'contracts'};
  const saved = new Function('verifiedPrices','expansionTotals','return ('+payload+');')(finalPrices,{monthly:12,annual:50});
  assert.equal(saved.source,'contracts');
  assert.equal(saved.currentMonthly,400);
  assert.equal(saved.newMonthly,412);
  assert.equal(saved.currentAnnual,100);
  assert.equal(saved.newAnnual,150);
  for (const [field, value] of [['currentPackageMonthly','packageMonthly'], ['currentCustomerPortalMonthly','customerPortalMonthly'], ['currentSmartConnectMonthly','smartConnectMonthly']]) {
    assert.equal(saved[field], finalPrices[value]);
    assert.ok(source.includes(`euro.format(relationCurrentPrices.${value})`));
  }
});
test('PDF price breakdown and comparison render the same relation-wide figures', () => {
  const { jsPDF } = require('jspdf');
  const pdf = fs.readFileSync('lib/pdf.ts', 'utf8');
  const functions = pdf.slice(pdf.indexOf('function ensurePage('), pdf.indexOf('function addParagraph('))
    + pdf.slice(pdf.indexOf('function addExpansionPriceComparison('), pdf.indexOf('function getSignatureDetails('));
  const render = new Function('euro', 'getAssetExpansionTotals', compile(functions) + '\nreturn {addExpansionPriceComparison, addExpansionCurrentBreakdown};')(
    pricing.euro, load('lib/asset-expansions.ts').getAssetExpansionTotals);
  const totals = calculate(all, config);
  const comparison = { source: 'contracts', currentMonthly: totals.monthly, newMonthly: totals.monthly + 12,
    currentAnnual: totals.annual, newAnnual: totals.annual + 50,
    currentPackageMonthly: totals.packageMonthly, currentCustomerPortalMonthly: totals.customerPortalMonthly,
    currentSmartConnectMonthly: totals.smartConnectMonthly };
  const doc = new jsPDF();
  const output = [];
  const text = doc.text.bind(doc);
  doc.text = (value, ...args) => { output.push(value); return text(value, ...args); };
  let y = render.addExpansionCurrentBreakdown(doc, comparison, 25);
  render.addExpansionPriceComparison(doc, comparison, [{ cadence: 'monthly', amount: 12 }, { cadence: 'annual', amount: 50 }], y + 10);
  for (const amount of [379, 50, 35, 464]) assert.ok(output.includes(`${pricing.euro.format(amount)} p/m`));
  for (const amount of [464, 476, 150, 200]) assert.ok(output.includes(pricing.euro.format(amount)));
  assert.ok(output.includes('Volgens actieve contractafspraken van alle administraties.'));
  if (process.env.PRICE_COMPARISON_PDF) doc.save(process.env.PRICE_COMPARISON_PDF);
  const estimateDoc = new jsPDF();
  const estimateText = [];
  const originalText = estimateDoc.text.bind(estimateDoc);
  estimateDoc.text = (value, x, y, ...args) => {
    estimateText.push(value);
    if (typeof value === 'string' && x === 18) assert.ok(x + estimateDoc.getTextWidth(value) < 194);
    return originalText(value, x, y, ...args);
  };
  render.addExpansionCurrentBreakdown(estimateDoc, { ...comparison, source: 'catalog' }, 25);
  assert.ok(estimateText.includes('Schatting volgens standaardprijslijst; contractprijzen ontbreken of zijn onvolledig.'));
  if (process.env.PRICE_COMPARISON_PDF) estimateDoc.save(process.env.PRICE_COMPARISON_PDF.replace('.pdf', '-estimate.pdf'));
});
test('confirmed contract prices override catalog prices across all administrations', () => {
  const rows = all.map(a => ({ ...a, contractPricing: { monthly: 0, agreementCount: 0 } }));
  rows[0].contractPricing = { monthly: 1000, agreementCount: 1 };
  rows[alpha.length].contractPricing = { monthly: 111.05, agreementCount: 1 };
  rows[alpha.length + beta.length].contractPricing = { monthly: 14.65, agreementCount: 1 };
  rows.push(asset('Domeinnaam klant.nl', 1, { contractPricing: { monthly: 50, agreementCount: 1 } }));
  assert.deepEqual(calculate(rows, config), { packageMonthly: 1111.05, customerPortalMonthly: 0, smartConnectMonthly: 0, monthly: 1111.05, annual: 175.8, source: 'contracts' });
});
test('incomplete contract prices explicitly fall back to an estimate; full discounts remain zero', () => {
  const rows = all.map(a => ({ ...a, contractPricing: { monthly: 0, agreementCount: 1 } }));
  assert.equal(calculate(rows, config).source, 'contracts');
  assert.equal(calculate(rows, config).monthly, 0);
  rows[0].contractPricing.monthly = null;
  assert.equal(calculate(rows, config).source, 'catalog');
  assert.equal(calculate(rows, config).monthly, 464);
});
