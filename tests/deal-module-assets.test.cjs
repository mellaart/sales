const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const ts = require('typescript');
const mod = { exports: {} };
new Function('module', 'exports', ts.transpileModule(readFileSync('lib/deal-assets.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText)(mod, mod.exports);
const { buildDealAssetPlan } = mod.exports;
const labels = ['Suite MKB koppeling', 'Mailchimp', 'Power BI', 'Leverschema'];
const line = (label, quantity = 1) => ({ group: 'Modules', label, quantity, cadence: 'monthly' });
const expansion = (packageKey, lines) => ({
  package_key: packageKey, package_name: 'Uitbreiding', modules: [],
  calculator_inputs: { quoteLayout: 'assets-expansion', assetsExpansion: { lines } },
});

for (const [pkg, ids] of Object.entries({
  lite: [351, 126, 127, 404], starter: [350, 140, 141, 406],
  basic: [349, 154, 155, 407], premium: [348, 168, 169, 408], enterprise: [347, 182, 183, 409],
})) {
  test(`${pkg}: each standalone module uses the existing package and retains its creation key`, () => {
    for (const [index, label] of labels.entries()) {
      const plan = buildDealAssetPlan(expansion(pkg, [line(label, 2)]));
      assert.deepEqual(plan.items.map(item => item.assetClassId), [ids[index], ids[index]]);
      assert.deepEqual(plan.items.map(item => item.key), ['expansion-0:1', 'expansion-0:2']);
      assert.deepEqual(plan.warnings, []);
    }
  });
  test(`${pkg}: existing combined quotes produce four separate assets without base licences`, () => {
    const deal = expansion(pkg, [line(`Module-uitbreiding: ${labels.join(', ')}`)]);
    const plan = buildDealAssetPlan(deal);
    assert.deepEqual(plan.items.map(item => item.assetClassId), ids);
    assert.equal(new Set(plan.items.map(item => item.key)).size, 4);
    assert.deepEqual(plan.warnings, []);
    assert.deepEqual(buildDealAssetPlan(deal), plan);
  });
}

test('PostNL remains manual without blocking the supported modules', () => {
  const plan = buildDealAssetPlan(expansion('basic', [line('Module-uitbreiding: Suite MKB koppeling, PostNL, Mailchimp')]));
  assert.deepEqual(plan.items.map(item => item.assetClassId), [349, 154]);
  assert.equal(plan.warnings.length, 1);
  assert.match(plan.warnings[0], /^PostNL:/);
});

test('one-time setup costs and conflicting package changes do not generate module assets', () => {
  const plan = buildDealAssetPlan(expansion('basic', [
    { ...line('Suite MKB koppeling'), cadence: 'once' },
    { ...line('Pakketadvies: Smart Trade Basic naar Premium'), group: 'Pakket' },
  ]));
  assert.deepEqual(plan.items, []);
  assert.equal(plan.warnings.length, 1);
});

test('invalid quantities and unknown packages never generate module assets', () => {
  for (const quantity of [0, -1, 1.5, 1001, 'invalid']) {
    const plan = buildDealAssetPlan(expansion('basic', [line('Suite MKB koppeling', quantity)]));
    assert.deepEqual(plan.items, []);
    assert.equal(plan.warnings.length, 1);
  }
  assert.deepEqual(buildDealAssetPlan(expansion('unknown', [line('Suite MKB koppeling')])).items, []);
});

test('regular Suite MKB sales still create their usual module asset', () => {
  const plan = buildDealAssetPlan({ package_key: 'basic', package_name: 'Basic',
    modules: [{ key: 'suiteMkb', qty: 1 }], calculator_inputs: {} });
  assert.equal(plan.items.filter(item => item.assetClassId === 349).length, 1);
  assert.deepEqual(plan.warnings, []);
});

test('Pieper naming: regular assets include administration before the sequence number', () => {
  const deal = { package_key: 'enterprise', package_name: 'Enterprise',
    modules: [{ key: 'powerBi', qty: 1 }],
    calculator_inputs: { extraUsers: 2, chauffeurExtraUsers: 1 } };
  const original = buildDealAssetPlan(deal);
  const plan = buildDealAssetPlan(deal, ' pieper_ermelo ');
  assert.deepEqual(plan.items.map(x => x.key), original.items.map(x => x.key));
  assert.equal(plan.items.find(x => x.key === 'license:1').name, 'Smart Trade Enterprise licentie (pieper_ermelo)');
  assert.equal(plan.items.find(x => x.key === 'chauffeur-extra-user:1').name,
    'Smart Trade Enterprise licentie extra gebruiker (chauffeursmodule) (pieper_ermelo)');
  const { nextAvailableAssetName, normalizeAssetName } = mod.exports;
  const name = plan.items.find(x => x.key === 'extra-user:1').name;
  const used = new Set([normalizeAssetName(name), normalizeAssetName(`${name} (2)`)]);
  assert.equal(nextAvailableAssetName(name, used), `${name} (3)`);
  assert.equal(nextAvailableAssetName(name, used), `${name} (4)`);
  assert.equal(nextAvailableAssetName(name.replace('pieper_ermelo', 'andere_admin'), used),
    name.replace('pieper_ermelo', 'andere_admin'));
});

test('expansion names match regular assets for modules, connections and chauffeur licences', () => {
  const plan = buildDealAssetPlan(expansion('enterprise', [
    line('Suite MKB koppeling'), line('Power BI'),
    { ...line('Smart Trade Enterprise Extra gebruiker'), group: 'Gebruikers' },
    { ...line('Smart Trade Enterprise Supportcontract Extra gebruiker'), group: 'Extra administratie' },
    { ...line('Licentie extra gebruiker (chauffeursmodule)'), group: 'Chauffeursmodule' },
    { ...line('Supportcontract extra gebruiker (chauffeursmodule)'), group: 'Chauffeursmodule' },
  ]), 'pieper_ermelo');
  assert.deepEqual(plan.warnings, []);
  assert.deepEqual(plan.items.map(x => x.name), [
    'Smart Trade Enterprise connect Suite MKB (pieper_ermelo)',
    'Smart Trade Enterprise module - Power BI (pieper_ermelo)',
    'Smart Trade Enterprise licentie extra gebruiker (pieper_ermelo)',
    'Smart Trade Enterprise supportcontract extra gebruiker (pieper_ermelo)',
    'Smart Trade Enterprise licentie extra gebruiker (chauffeursmodule) (pieper_ermelo)',
    'Smart Trade Enterprise supportcontract extra gebruiker (chauffeursmodule) (pieper_ermelo)',
  ]);
});

test('miscellaneous layout never provisions a base license for a one-time service', () => {
  const deal = expansion('basic', [{ group: 'Diversen', label: 'Consultancy', cadence: 'once', quantity: 1, amount: 125 }]);
  deal.calculator_inputs.quoteLayout = 'miscellaneous';
  assert.deepEqual(buildDealAssetPlan(deal).items, []);
});

const serviceLine = (label, quantity = 1) => ({ group: 'Servicekosten', label, quantity, cadence: 'annual' });

test('existing service-only deals plan one asset per terminal without a Smart Trade package', () => {
  const deal = expansion(null, [serviceLine('CCV servicekosten', 2), serviceLine('Worldline servicekosten YOMANI')]);
  const plan = buildDealAssetPlan(deal, 'Voorbeeld');
  assert.deepEqual(plan.items.map(item => [item.key, item.assetClassId, item.name]), [
    ['expansion-0:1', 114, 'CCV servicekosten (Voorbeeld)'],
    ['expansion-0:2', 114, 'CCV servicekosten (Voorbeeld)'],
    ['expansion-1:1', 113, 'Worldline servicekosten YOMANI (Voorbeeld)'],
  ]);
  assert.deepEqual(plan.warnings, []);
});

test('saved Worldline quotes support custom descriptions and skip the equipment and setup lines', () => {
  const products = [
    { group: 'Producten', label: 'Betaalterminal', quantity: 2, cadence: 'once' },
    { group: 'Producten', label: 'Setupkosten plug & play', quantity: 2, cadence: 'once' },
  ];
  const service = serviceLine('Jaarlijks onderhoud betaalterminal', 2);
  const legacy = buildDealAssetPlan(expansion('basic', [...products, service]));
  const current = buildDealAssetPlan(expansion('basic', [...products, { ...service, serviceCostKey: 'worldline' }]));
  assert.deepEqual(current, legacy);
  assert.deepEqual(legacy.items.map(item => [item.key, item.assetClassId]), [
    ['expansion-2:1', 113], ['expansion-2:2', 113],
  ]);
  assert.deepEqual(legacy.warnings, []);
});

test('unrecognized, one-time and invalid service lines do not create assets in a mixed deal', () => {
  const plan = buildDealAssetPlan(expansion('basic', [
    serviceLine('Onbekende service'), { ...serviceLine('Worldline servicekosten'), cadence: 'once' },
    serviceLine('CCV servicekosten', 1.5), line('Mailchimp'), serviceLine('CCV servicekosten'),
  ]));
  assert.deepEqual(plan.items.map(item => [item.key, item.assetClassId]), [
    ['expansion-3:1', 154], ['expansion-4:1', 114],
  ]);
  assert.equal(plan.warnings.length, 2);
});
