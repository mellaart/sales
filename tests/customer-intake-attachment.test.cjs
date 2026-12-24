const assert = require('node:assert/strict');
const fs = require('node:fs');
const { test } = require('node:test');
const ts = require('typescript');
const { PDFDocument } = require('pdf-lib');
const { PGlite } = require('@electric-sql/pglite');

function load(file, deps = {}) {
  const mod = { exports: {} };
  const js = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  new Function('module', 'exports', 'require', js)(mod, mod.exports, (key) => deps[key] ?? require(key));
  return mod.exports;
}

const intakeModel = load('lib/customer-intake.ts', { '@/lib/iban': load('lib/iban.ts') });
const pdf = load('lib/customer-intake-pdf.ts', { '@/lib/customer-intake': intakeModel, '@/lib/pdf-image': {} });
const form = {
  ...intakeModel.EMPTY_CUSTOMER_INTAKE_DATA,
  deliveryName: 'Fictieve Klant BV',
  deliveryStreet: 'Voorbeeldstraat',
  deliveryNumber: '10',
  deliveryPostcode: '1234 AB',
  deliveryCity: 'Teststad',
  contactEmail: 'contact@example.test',
};

function setup({ linkStatus = 201, invalidRelation = false, initialRelation = 4211, legacy = false } = {}) {
  const calls = [];
  const relationId = 4211;
  let state = legacy ? null : { relationId: initialRelation };
  let checkpointAtLink;
  const attachment = load('lib/customer-intake-attachment.ts', {
    '@/lib/customer-intake-pdf': pdf,
    '@/lib/smart-trade-pull-test': {
      getSmartTradePullConfig: () => ({ baseUrl: 'https://example.test/v3/api' }),
      getSmartTradePullHeaders: () => ({ authorization: 'Basic fictief', company: 'test' }),
      fetchWithSmartTradeTimeout: async (url, headers, environment, request) => {
        calls.push({ url, headers, environment, request });
        if (url.endsWith('/files/upload')) return Response.json({ data: { id: 7305 } }, { status: 201 });
        checkpointAtLink = state;
        if (linkStatus === null) throw new Error('Verbinding verbroken');
        if (linkStatus !== 201) return new Response(null, { status: linkStatus });
        return Response.json({ data: {
          id: 9902,
          type: 'relatie',
          typeId: invalidRelation ? 4444 : relationId,
          file: { id: 7305 },
        } }, { status: 201 });
      },
    },
  });
  const syncResults = [];
  const sync = load('lib/customer-intake-server.ts', {
    '@/lib/local-auth': {},
    '@/lib/customer-intake': intakeModel,
    '@/lib/customer-intake-attachment': attachment,
    '@/lib/smart-trade-relations': { syncCustomerIntakeToSmartTrade: async () => ({ mandate: 'skipped' }) },
    '@/lib/local-db': {
      withAdvisoryLock: async (key, fn) => {
        assert.equal(key, 'customer-intake-sync:intake');
        return fn({ query: async (sql, params) => {
          if (sql.includes('select ci.*')) return { rows: [{
            id: 'intake',
            smart_trade_relation_id: relationId,
            submitted_at: '2026-12-24T11:00:00Z',
            form_data: form,
            smart_trade_attachment: state,
          }] };
          if (sql.includes('set smart_trade_attachment')) state = JSON.parse(params[1]);
          if (sql.includes('smart_trade_sync_attempted_at')) syncResults.push(params[1]);
          return { rows: [] };
        } });
      },
    },
  });
  return {
    calls,
    syncResults,
    get state() { return state; },
    get checkpointAtLink() { return checkpointAtLink; },
    set linkStatus(status) { linkStatus = status; },
    run: () => sync.syncSubmittedCustomerIntake('intake'),
  };
}

test('uploads a readable PDF as multipart, links it to the deal relation and saves both IDs', async () => {
  const app = setup();
  assert.equal((await app.run()).ok, true);
  const [upload, link] = app.calls;
  assert.equal(upload.url, 'https://example.test/v3/api/files/upload');
  assert.equal(upload.request.method, 'POST');
  assert.equal(upload.request.redirect, 'error');
  assert.equal(upload.headers.company, 'test');
  assert.equal(upload.headers['content-type'], undefined);
  const multipart = await new Request(upload.url, upload.request).formData();
  const file = multipart.get('file');
  assert.equal(file.name, 'Smart-Trade-klantgegevens-Fictieve-Klant-BV.pdf');
  assert.equal(file.type, 'application/pdf');
  assert.equal((await PDFDocument.load(await file.arrayBuffer())).getPageCount(), 1);
  assert.equal(link.url, 'https://example.test/v3/api/documents');
  assert.deepEqual(JSON.parse(link.request.body), {
    file: 7305,
    sendWithInvoice: false,
    object: { type: 'relatie', id: 4211 },
  });
  assert.deepEqual(app.checkpointAtLink, { relationId: 4211, fileId: 7305, linkPending: true });
  assert.deepEqual(app.state, { relationId: 4211, fileId: 7305, documentId: 9902 });
  assert.deepEqual(app.syncResults, [null]);
  assert.equal((await app.run()).ok, true);
  assert.equal(app.calls.length, 2);
});

test('retries a rejected document link using the same uploaded file', async () => {
  const app = setup({ linkStatus: 429 });
  assert.equal((await app.run()).ok, false);
  assert.deepEqual(app.state, { relationId: 4211, fileId: 7305 });
  app.linkStatus = 201;
  assert.equal((await app.run()).ok, true);
  assert.equal(app.calls.filter(({ url }) => url.endsWith('/files/upload')).length, 1);
  assert.equal(app.state.documentId, 9902);
});

test('does not send a second link when the first link has an unconfirmed outcome', async () => {
  for (const options of [{ linkStatus: null }, { linkStatus: 502 }, { invalidRelation: true }]) {
    const app = setup(options);
    assert.match((await app.run()).error, /niet worden bevestigd.*7305/);
    assert.equal(app.state.linkPending, true);
    assert.match((await app.run()).error, /niet worden bevestigd.*7305/);
    assert.equal(app.calls.length, 2);
  }
});

test('leaves old forms alone and refuses to attach to a relation changed after submission', async () => {
  const old = setup({ legacy: true });
  assert.equal((await old.run()).ok, true);
  assert.equal(old.calls.length, 0);

  const changed = setup({ initialRelation: 4321 });
  assert.match((await changed.run()).error, /relatienummer.*gewijzigd/);
  assert.equal(changed.calls.length, 0);
});

test('submission pins the deal relation and resets the attachment state only for the current link', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create table deals (id text primary key, smart_trade_relation_id bigint);
      create table customer_intakes (
        id text primary key, deal_id text references deals, token_version integer, status text,
        expires_at timestamptz, submitted_at timestamptz, processed_at timestamptz, processed_by text,
        form_data jsonb, recipient_email text, direct_debit_mandate jsonb, notification_sent_at timestamptz,
        notification_error text, smart_trade_synced_at timestamptz, smart_trade_sync_attempted_at timestamptz,
        smart_trade_sync_error text, smart_trade_attachment jsonb, updated_at timestamptz
      );
      insert into deals values ('deal', 4211);
      insert into customer_intakes (id, deal_id, token_version, status, expires_at, smart_trade_attachment)
      values ('intake', 'deal', 2, 'open', now() + interval '1 day', '{"documentId":9902}');
    `);
    const api = load('lib/customer-intake-server.ts', {
      '@/lib/local-auth': {},
      '@/lib/local-db': { withTransaction: (run) => db.transaction(run) },
      '@/lib/customer-intake': intakeModel,
      '@/lib/customer-intake-attachment': {},
      '@/lib/smart-trade-relations': {},
    });
    const request = new Request('https://example.test/klantgegevens/intake');
    assert.equal(await api.submitPublicCustomerIntake(request, 'intake', 1, form, {}), null);
    const saved = await api.submitPublicCustomerIntake(request, 'intake', 2, form, {});
    assert.deepEqual(saved.smart_trade_attachment, { relationId: 4211 });
    assert.equal(saved.form_data.deliveryName, form.deliveryName);
    assert.equal(saved.status, 'submitted');
  } finally {
    await db.close();
  }
});
