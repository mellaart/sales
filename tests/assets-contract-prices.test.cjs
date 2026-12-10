const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const compiled = ts.transpileModule(fs.readFileSync('lib/smart-trade-api.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const agreement = (id, rate, extra = {}) => ({ id, contract: 7, rate: String(rate), assetQuantity: '1', discountPercentage: '0', startsAt: '2026-01-01', endsAt: null, isConcept: false, ...extra });
const asset = (id, agreements, extra = {}) => ({ id, name: `Smart Trade Basic licentie (${id})`, decommissionedAt: null, contractAgreements: agreements, ...extra });
async function fetchAssets(rows, options = {}) {
  const calls = [];
  const m = { exports: {} };
  const fetch = async input => {
    const url = new URL(input);
    calls.push(url.pathname + url.search);
    let data, meta;
    if (url.pathname.endsWith('/asset_classes')) data = [];
    else if (url.pathname.endsWith('/assets')) {
      const page = Number(url.searchParams.get('page'));
      data = options.pages ? options.pages[page - 1] : rows;
      if (options.pages) meta = { pagination: { total_pages: options.pages.length } };
    } else if (url.pathname.includes('/contracts/')) {
      if (options.contractFailure) return new Response('Unavailable', { status: 503 });
      data = options.contract ?? { status: 'active', startsAt: '2025-01-01', endsAt: null, billingInterval: 3 };
    } else if (url.pathname.includes('/assets/')) data = options.detail;
    else throw new Error(`Unexpected request ${input}`);
    return new Response(JSON.stringify({ data, meta }));
  };
  class FixedDate extends Date { static now() { return Date.parse(options.now ?? '2026-12-01T10:00:00Z'); } }
  new Function('module', 'exports', 'require', 'fetch', 'process', 'Date', compiled)(m, m.exports, () => ({}), fetch,
    { env: { SMART_TRADE_API_BASE_URL: 'https://test.invalid/v3/api', SMART_TRADE_COMPANY_KEY: 'test', SMART_TRADE_API_USER: 'test', SMART_TRADE_API_PASSWORD: 'test' } }, FixedDate);
  return { assets: await m.exports.getAssetsWithModulesForRelation('1135', options.asOf), calls };
}
test('reads raw and enveloped agreements/articles, discounts and agreement quantity exactly once', async () => {
  const a = agreement(1, 25, { assetQuantity: '3', discountPercentage: '20', article: { description: 'Speciale prijs' } });
  const result = await fetchAssets([asset(1, [a, a], { quantity: 3 }), asset(2, { data: [agreement(2, 55, { discountPercentage: '100', article: { data: { name: 'Inbegrepen' } } })] })]);
  assert.deepEqual(result.assets.map(a => a.contractPricing.monthly), [60, 0]);
  assert.deepEqual(result.assets.map(a => a.modules[0].name), ['Speciale prijs', 'Inbegrepen']);
  assert.equal(result.calls.filter(p => p.includes('/contracts/')).length, 1);
});

test('future assets use agreements and contract prices valid on the selected reference date', async () => {
 const rows=[asset(2525,[agreement(1,85,{startsAt:'2027-01-01'}),agreement(2,95,{startsAt:'2027-02-01'})],{commissionedAt:'2027-01-01'})];
 assert.equal((await fetchAssets(rows)).assets.length,0);
 const result=await fetchAssets(rows,{asOf:'2027-01-01',contract:{status:'active',startsAt:'2027-01-01'}});
 assert.equal(result.assets.length,1);
 assert.equal(result.assets[0].contractPricing.monthly,85);
 assert.deepEqual(result.assets[0].modules.map(m=>m.active),[true,false]);
});

test('January from-date includes March assets and uses their March contract prices', async () => {
 const rows=[asset(2525,[agreement(1,85,{startsAt:'2027-03-01'})],{commissionedAt:'2027-02-28T23:00:00Z'})];
 const result=await fetchAssets(rows,{asOf:'2027-01-01',contract:{status:'active',startsAt:'2027-03-01'}});
 assert.equal(result.assets.length,1);
 assert.equal(result.assets[0].contractPricing.monthly,85);
 assert.equal(result.assets[0].modules[0].active,true);
});
test('only current non-concept agreements count, including Amsterdam date-only boundaries', async () => {
  const rows = [asset(1, [agreement(1, 10, { startsAt: '2026-12-01', endsAt: '2026-12-01' }),
    agreement(2, 100, { startsAt: '2026-12-02' }), agreement(3, 100, { endsAt: '2026-11-30' }),
    agreement(4, 100, { isConcept: true }), agreement(5, 100, { isConcept: '1' })])];
  const result = await fetchAssets(rows, { now: '2026-11-30T23:30:00Z' });
  assert.equal(result.assets[0].contractPricing.monthly, 10);
  assert.deepEqual(result.assets[0].modules.map(m => m.active), [true, false, false, false, false]);
  assert.equal((await fetchAssets(rows, { now: '2026-12-01T22:59:59Z' })).assets[0].contractPricing.monthly, 10);
});
test('inactive or future contracts contribute zero; missing contract data is not zero', async () => {
  const rows = [asset(1, [agreement(1, 40)])];
  for (const contract of [{ status: 'cancelled' }, { status: 'active', startsAt: '2027-01-01' }, { status: 'active', endsAt: '2026-11-30' }]) {
    assert.equal((await fetchAssets(rows, { contract })).assets[0].contractPricing.monthly, 0);
  }
  assert.equal((await fetchAssets(rows, { contractFailure: true })).assets[0].contractPricing.monthly, null);
});
test('zero and credits are valid; missing, malformed, or invalid active pricing is unavailable', async () => {
  const rows = [asset(1, [agreement(1, 0)]), asset(2, [agreement(2, -10)]),
    ...[{ rate: null }, { rate: '' }, { assetQuantity: undefined }, { discountPercentage: 101 }, { startsAt: 'invalid' }].map((extra, i) => asset(i + 3, [agreement(i + 3, 10, extra)]))];
  assert.deepEqual((await fetchAssets(rows)).assets.map(a => a.contractPricing.monthly), [0, -10, null, null, null, null, null]);
});
test('fetches every asset page, deduplicates assets, and retains rows when another asset needs detail', async () => {
  const first = asset(1, [agreement(1, 20)]);
  const second = asset(2, null);
  const { assets, calls } = await fetchAssets([], { pages: [[first], [first, second]], detail: asset(2, [agreement(2, 30)]) });
  assert.deepEqual(assets.map(a => a.contractPricing.monthly), [20, 30]);
  assert.equal(calls.filter(p => p.includes('/assets/')).length, 1);
});
test('relation 1135 rates reproduce €1111.05 monthly without web hosting or annual service costs', async () => {
  const prices = [...Array(16).fill(40.3), 142.8, ...Array(4).fill(55), ...Array(6).fill(5.5), 30.15, 40.3];
  const rows = prices.map((price, i) => asset(i + 1, [agreement(i + 1, price)]));
  rows.push(asset(99, [agreement(99, 55, { discountPercentage: 100 })]));
  const { assets } = await fetchAssets(rows);
  assert.equal(Math.round(assets.reduce((sum, a) => sum + a.contractPricing.monthly, 0) * 100) / 100, 1111.05);
});
