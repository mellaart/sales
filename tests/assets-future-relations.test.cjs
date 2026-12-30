const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
function load(file, deps = {}, globals = {}) {
  const m = { exports: {} };
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  new Function('module', 'exports', 'require', ...Object.keys(globals), code)(m, m.exports, n => deps[n] ?? {}, ...Object.values(globals));
  return m.exports;
}
test('Assets finds non-software relations by ID and name while default searches stay filtered', async () => {
  const future = { id: 2525, company: 'Toekomstige klant', postcode: '1234AB', customFields: [] };
  const current = { ...future, id: 42, company: 'Bestaande klant', customFields: [{ typeId: 6, value: true }] };
  const api = load('lib/smart-trade-api.ts', {}, {
    process: { env: { SMART_TRADE_API_BASE_URL: 'https://test.invalid/v3/api', SMART_TRADE_COMPANY_KEY: 'test', SMART_TRADE_API_USER: 'test', SMART_TRADE_API_PASSWORD: 'test' } },
    fetch: async input => {
      const url = new URL(input);
      const data = url.pathname.endsWith('/relations/2525') ? future : url.searchParams.get('page') === '1' ? [future, current] : [];
      return new Response(JSON.stringify({ data }));
    },
  });
  assert.deepEqual(await api.searchRelations('2525'), []);
  assert.equal((await api.searchRelations('2525', true))[0].id, 2525);
  assert.deepEqual(await api.searchRelations('Toekomstige'), []);
  assert.equal((await api.searchRelations('Toekomstige', true))[0].id, 2525);
  assert.deepEqual((await api.searchRelations('klant')).map(r => r.id), [42]);
});
test('software and all-relation searches do not share cached results', async () => {
  const route = load('app/api/smart-trade/relations/search/route.ts', {
    'next/server': { NextResponse: { json: body => body } },
    '@/lib/smart-trade-api': { getRelationName: r => r.company, searchRelations: async (_query, all) => all ? [{ id: 2525, company: 'Toekomstige klant' }] : [] },
  });
  const run = suffix => route.GET(new Request('https://test.invalid/?query=2525' + suffix));
  assert.deepEqual((await run('')).relations, []);
  assert.equal((await run('&scope=all')).relations[0].id, '2525');
  assert.deepEqual((await run('')).relations, []);
});
test('asset endpoint validates and forwards the selected reference date', async () => {
  const calls = [];
  const route = load('app/api/smart-trade/assets/by-relation/route.ts', {
    '@/lib/planner-asset': load('lib/planner-asset.ts'),
    'next/server': { NextResponse: { json: (body, options) => ({ body, ...options }) } },
    '@/lib/smart-trade-api': { getRelationAssetSnapshot: async (...args) => { calls.push(args); return { assets: [], availableStartDates: ['2027-01-01'] }; } },
  });
  const run = date => route.GET(new Request('https://test.invalid/?relationId=2525&asOf=' + date));
  assert.equal((await run('2027-01-01')).body.asOf, '2027-01-01');
  assert.equal((await run('2027-02-30')).status, 400);
  const current = 'https://test.invalid/?relationId=2525';
  assert.equal((await route.GET(new Request(current + '&includeFuture=true'))).body.asOf, null);
  await route.GET(new Request(current));
  assert.deepEqual(calls, [['2525', '2027-01-01', true], ['2525', undefined, true], ['2525', undefined, false]]);
});
