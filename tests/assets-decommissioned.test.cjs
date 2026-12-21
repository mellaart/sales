const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');

const compiled = ts.transpileModule(fs.readFileSync('lib/smart-trade-api.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const boundary = Date.parse('2026-07-01T00:00:00Z');
const asset = (id, decommissionedAt, extra = {}) => ({
  id, name: 'Smart Trade Enterprise connect UNLIT', decommissionedAt,
  contractAgreements: { data: [{ id: 10, endsAt: null }] }, ...extra,
});

async function loadAssets(rows, { now = boundary, included = false, details = {}, asOf, includeFuture, beforeResponse } = {}) {
  const calls = [];
  const module = { exports: {} };
  const fetch = async (url) => {
    const path = new URL(url).pathname;
    calls.push(path);
    await beforeResponse?.(path);
    let data;
    if (path.endsWith('/asset_classes')) data = [];
    else if (path.endsWith('/assets')) data = included ? [] : rows;
    else if (path.endsWith('/relations/42')) data = { assets: { data: rows } };
    else data = details[path.split('/').pop()];
    assert.notEqual(data, undefined, `Unexpected request: ${path}`);
    return new Response(JSON.stringify({ data }), { headers: { 'Content-Type': 'application/json' } });
  };
  class FixedDate extends Date { static now() { return now; } }
  const process = { env: {
    SMART_TRADE_API_BASE_URL: 'https://example.test/v3/api',
    SMART_TRADE_COMPANY_KEY: 'test', SMART_TRADE_API_USER: 'test', SMART_TRADE_API_PASSWORD: 'test',
  } };
  new Function('module', 'exports', 'require', 'fetch', 'process', 'Date', compiled)(
    module, module.exports, () => ({}), fetch, process, FixedDate,
  );
  return { ...await module.exports.getRelationAssetSnapshot('42', asOf, includeFuture), calls };
}

test('excludes decommissioned assets even with active contract rules; keeps null, missing and future dates', async () => {
  const { assets } = await loadAssets([
    asset(1, '2026-06-30T23:59:59Z'), asset(2, '2026-07-01T00:00:00Z'),
    asset(3, '2026-07-01T02:00:00+02:00'), asset(4, null),
    asset(5, undefined), asset(6, '2026-07-01T00:00:01Z'), asset(7, 'invalid'),
  ]);
  assert.deepEqual(assets.map(a => a.id), ['4', '5', '6', '7']);
  assert.equal(assets[0].modules[0].active, true);
});

test('excludes from the exact boundary onward, including the reported October case', async () => {
  const rows = [asset(123, '2026-07-01T00:00:00+00:00')];
  assert.equal((await loadAssets(rows, { now: boundary - 1 })).assets.length, 1);
  assert.equal((await loadAssets(rows)).assets.length, 0);
  assert.equal((await loadAssets(rows, { now: Date.parse('2026-10-09T12:00:00Z') })).assets.length, 0);
});

test('filters relation-included assets as well', async () => {
  const { assets } = await loadAssets([asset(1, '2026-07-01T00:00:00Z'), asset(2, null)], { included: true });
  assert.deepEqual(assets.map(a => a.id), ['2']);
});

test('filters detail responses and skips fetching already decommissioned assets', async () => {
  const { assets, calls } = await loadAssets([
    asset(1, '2026-07-01T00:00:00Z', { contractAgreements: null }),
    asset(2, undefined, { contractAgreements: null }),
    asset(3, null, { contractAgreements: null }),
  ], { details: { 2: asset(2, '2026-07-01T00:00:00Z'), 3: asset(3, null) } });
  assert.deepEqual(assets.map(a => a.id), ['3']);
  assert.equal(calls.includes('/v3/api/assets/1'), false);
});

test('future replacements only count from their commissioned date', async () => {
 const {assets}=await loadAssets([
  asset(1,null,{commissionedAt:'2026-07-01T00:00:01Z'}),
  asset(2,null,{commissionedAt:'2026-07-01T00:00:00Z'}),
  asset(3,null,{commissionedAt:'2026-06-30T00:00:00Z'}),
 ]);
 assert.deepEqual(assets.map(a=>a.id),['2','3']);
});

test('a from-date includes later starts and excludes assets ended by that date', async () => {
 const rows=[asset(1,'2027-01-01T00:00:00Z'),asset(2,null,{commissionedAt:'2027-01-01T00:00:00Z'}),
  asset(3,null,{commissionedAt:'2027-02-01T00:00:00Z'})];
 assert.deepEqual((await loadAssets(rows)).assets.map(a=>a.id),['1']);
 assert.deepEqual((await loadAssets(rows)).availableStartDates,['2027-01-01','2027-02-01']);
 assert.deepEqual((await loadAssets(rows,{asOf:'2027-01-01'})).assets.map(a=>a.id),['2','3']);
 assert.deepEqual((await loadAssets(rows,{asOf:'2027-01-01',included:true})).assets.map(a=>a.id),['2','3']);
});

test('invalid reference dates are rejected', async () => {
 for(const asOf of ['2027-02-30','invalid','2027-1-1']) await assert.rejects(loadAssets([],{asOf}),/peildatum/);
});

test('start-date choices use Dutch calendar dates for UTC timestamps', async () => {
 const result=await loadAssets([asset(1,null,{commissionedAt:'2027-02-28T23:00:00Z'})],{asOf:'2027-03-01'});
 assert.deepEqual(result.availableStartDates,['2027-03-01']);
 assert.equal(result.assets.length,1);
});

test('the overview includes current and future assets and excludes assets that never become active', async () => {
  const rows = [
    asset(1, null),
    asset(2, null, { commissionedAt: '2026-07-01T00:00:00Z' }),
    asset(3, null, {
      commissionedAt: '2026-08-31T22:00:00Z',
      contractAgreements: [{ id: 11, startsAt: '2026-09-01' }],
    }),
    asset(4, '2026-07-01T00:00:00Z'),
    asset(5, '2026-08-01', { commissionedAt: '2026-08-01' }),
  ];

  const { assets } = await loadAssets(rows, { includeFuture: true });
  assert.deepEqual(assets.map(({ id, futureStartDate }) => [id, futureStartDate]), [
    ['1', null], ['2', null], ['3', '2026-09-01'],
  ]);
  assert.equal(assets[2].modules[0].active, true);
});

test('loads asset classes and asset details in parallel with bounded detail concurrency', async () => {
  const rows = Array.from({ length: 7 }, (_, index) => asset(index + 1, null, { contractAgreements: null }));
  const details = Object.fromEntries(rows.map(({ id }) => [id, asset(id, null)]));
  let classesLoading = false;
  let listOverlapped = false;
  let pendingDetails = 0;
  let maxPendingDetails = 0;
  const { assets } = await loadAssets(rows, {
    details,
    beforeResponse: async (path) => {
      if (path.endsWith('/asset_classes')) {
        classesLoading = true;
        await new Promise(setImmediate);
        classesLoading = false;
      } else if (path.endsWith('/assets')) {
        listOverlapped = classesLoading;
      } else if (path.includes('/assets/')) {
        pendingDetails++;
        maxPendingDetails = Math.max(maxPendingDetails, pendingDetails);
        await new Promise(setImmediate);
        pendingDetails--;
      }
    },
  });
  assert.equal(listOverlapped, true);
  assert.equal(maxPendingDetails, 5);
  assert.deepEqual(assets.map(({ id }) => id), rows.map(({ id }) => String(id)));
});
