const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
function load(file, dependencies = {}) {
  const module = { exports: {} };
  const compiled = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  new Function('module', 'exports', 'require', compiled)(module, module.exports, name => dependencies[name]);
  return module.exports;
}
const administrations = load('lib/asset-administrations.ts', {
  './inspection-administrations': load('lib/inspection-administrations.ts'),
});
async function normalize(assets) {
  const { GET } = load('app/api/smart-trade/assets/by-relation/route.ts', {
    '@/lib/planner-asset': load('lib/planner-asset.ts'),
    'next/server': { NextResponse: { json: body => body } },
    '@/lib/smart-trade-api': { getRelationAssetSnapshot: async () => ({ assets: assets.map((asset, id) => ({ id, modules: [], ...asset })), availableStartDates: [] }) },
  });
  return (await GET(new Request('https://example.test/?relationId=42'))).assets;
}
test('Suite MKB remains assigned to its administration after fetching assets', async () => {
  const assets = await normalize([
    { name: 'Smart Trade Basic licentie (nieuwenhuis)' },
    { name: 'Smart Trade Basic connect Suite MKB (nieuwenhuis)' },
    { name: 'Smart Trade Basic licentie (andere_administratie)' },
  ]);
  const selected = administrations.getAdministrationAssets(assets, 'nieuwenhuis');
  assert.deepEqual(selected.map(a => a.name), [
    'Smart Trade Basic licentie (nieuwenhuis)',
    'Smart Trade Basic module - Suite MKB koppeling (nieuwenhuis)',
  ]);
  assert.equal(administrations.getAdministrationAssets(assets, 'andere_administratie').length, 1);
});
test('normalization preserves suffixes for all packages and digital signing', async () => {
  for (const pkg of ['Lite', 'Starter', 'Basic', 'Premium', 'Enterprise']) {
    for (const [source, expected] of [['connect Suite MKB', 'Suite MKB koppeling'], ['module - Digitaal ondertekenen', 'Digitale ondertekening']]) {
      for (const suffix of ['', ' (nieuwenhuis)', ' (nieuwenhuis) (2)']) {
        const [asset] = await normalize([{ name: `Smart Trade ${pkg} ${source}${suffix}` }]);
        assert.equal(asset.name, `Smart Trade ${pkg} module - ${expected}${suffix}`);
      }
    }
  }
});
test('unrelated asset names remain unchanged', async () => {
  const name = 'Smart Trade Basic module - Kassa (nieuwenhuis)';
  assert.equal((await normalize([{ name }]))[0].name, name);
});
