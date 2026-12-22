const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');

function load(file, dependencies = {}, globals = {}) {
  const module = { exports: {} };
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  new Function('module', 'exports', 'require', ...Object.keys(globals), code)(
    module, module.exports, (name) => dependencies[name], ...Object.values(globals),
  );
  return module.exports;
}

test('requests only the primary contact and handles an empty filtered list', async () => {
  let contacts = [{ id: 8, firstName: 'Noor', lastName: 'Jansen', email: 'noor@example.test', isPrimary: true }];
  const api = load('lib/smart-trade-api.ts', {}, {
    process: { env: {
      SMART_TRADE_API_BASE_URL: 'https://example.test/v3/api',
      SMART_TRADE_COMPANY_KEY: 'test',
      SMART_TRADE_API_USER: 'test',
      SMART_TRADE_API_PASSWORD: 'test',
    } },
    fetch: async (url, options) => {
      assert.equal(url, 'https://example.test/v3/api/relations/42/contactpersons?isPrimary=true');
      assert.equal(options.headers.company, 'test');
      assert.match(options.headers.authorization, /^Basic /);
      return Response.json({ data: contacts });
    },
  });
  assert.deepEqual(await api.getPrimaryContactPersonForRelation('42'), {
    id: '8', name: 'Noor Jansen', email: 'noor@example.test',
  });
  contacts = [];
  assert.equal(await api.getPrimaryContactPersonForRelation('42'), null);
});

test('contact and relationship views fetch independently, with the combined view still available', async () => {
  const contact = { name: 'Noor Jansen' };
  const relation = { postcode: '1234AB' };
  const calls = [];
  const { GET } = load('app/api/smart-trade/relations/[relationId]/route.ts', {
    'next/server': { NextResponse: { json: (body, options) => ({ body, ...options }) } },
    '@/lib/smart-trade-api': {
      getPrimaryContactPersonForRelation: async () => { calls.push('contact'); return contact; },
      getRelationById: async (_id, _overrides, options) => {
        calls.push(options?.includeCustomFields === false ? 'relation without custom fields' : 'relation');
        return relation;
      },
    },
  });
  const request = (query = '') => GET(new Request(`https://example.test/relations/42${query}`), {
    params: Promise.resolve({ relationId: '42' }),
  });
  assert.deepEqual((await request('?view=primary-contact')).body, { primaryContact: contact });
  assert.deepEqual(calls.splice(0), ['contact']);
  assert.deepEqual((await request('?view=relation')).body, { relation });
  assert.deepEqual(calls.splice(0), ['relation without custom fields']);
  assert.deepEqual((await request()).body, { relation, primaryContact: contact, primaryContactError: null });
  assert.deepEqual(calls, ['relation', 'contact']);
});

test('a postcode on contactAddress needs neither custom fields nor an address fallback', async () => {
  const includes = [];
  const api = load('lib/smart-trade-api.ts', {}, {
    process: { env: {
      SMART_TRADE_API_BASE_URL: 'https://example.test/v3/api',
      SMART_TRADE_COMPANY_KEY: 'test',
      SMART_TRADE_API_USER: 'test',
      SMART_TRADE_API_PASSWORD: 'test',
    } },
    fetch: async (url) => {
      const request = new URL(url);
      assert.equal(request.pathname, '/v3/api/relations/2499');
      includes.push(request.searchParams.get('include'));
      return Response.json({ data: { id: 2499, contactAddress: { data: { postcode: '1234AB' } } } });
    },
  });
  assert.equal((await api.getRelationById('2499', undefined, { includeCustomFields: false })).postcode, '1234AB');
  await api.getRelationById('2499');
  assert.deepEqual(includes, ['contactAddress', 'contactAddress,customFields']);
});
