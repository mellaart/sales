const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const { PGlite } = require('@electric-sql/pglite');

test('upselling tickets use the deal relation, confirmed cost order and durable duplicate protection', async () => {
  const db = new PGlite();
  try {
    await db.exec('create table app_settings(key text primary key,payload jsonb,updated_at timestamptz); create table profiles(employee_relation_id bigint, full_name text, email text)');
    await db.exec("insert into profiles values (21,'Consultant',null)");
    await db.exec("create table deals(id text primary key, calculator_inputs jsonb)");
    await db.query("insert into deals values ($1,$2)", ['deal', JSON.stringify({
      assetsExpansion: { lines: [{ group: 'Diversen', cadence: 'once', miscellaneousKind: 'development', quantity: 1, label: 'Module B', amount: 40 }] },
    })]);
    let actor = { ok: true, user: { id: 'admin', email: 'admin@example.test' }, profile: {} };
    let deal = { id: 'deal', accepted_at: '2026-12-01', smart_trade_relation_id: 123, calculator_inputs: { quoteLayout: 'assets-expansion' } };
    const calls = [];
    let fail = false;
    const nameModule = {exports:{}};
    new Function('module','exports',ts.transpileModule(fs.readFileSync('lib/implementation-ticket-name.ts','utf8'), {compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText)(nameModule,nameModule.exports);
    const orderModule = { exports: {} };
    const orderCode = ts.transpileModule(fs.readFileSync('lib/implementation-order.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
    new Function('module', 'exports', orderCode)(orderModule, orderModule.exports);
    const dependencies = {
      '@/lib/implementation-order': orderModule.exports,
      '@/lib/implementation-ticket-name': nameModule.exports,
      'next/server': { NextResponse: { json: (body, init) => ({ body, ...init }) } },
      '@/lib/local-auth': { requireLocalUser: async () => actor },
      '@/lib/local-db': { query: (sql, values) => db.query(sql, values) },
      '@/lib/local-table': { executeLocalTableQuery: async () => ({ data: deal }) },
      '@/lib/protected-admin': { isProtectedAdminEmail: email => email === 'admin@example.test' },
      '@/lib/deal-relation': { getDealRelationId: d => d.smart_trade_relation_id },
      '@/lib/smart-trade-pull-test': {
        getSmartTradePullHeaders: () => ({}),
        fetchWithSmartTradeTimeout: async (url, headers, environment, request) => {
          calls.push(JSON.parse(request.body));
          if (fail) throw new Error('timeout');
          return new Response(JSON.stringify({ data: { id: 987 } }), { status: 201 });
        },
      },
    };
    const ticketModule = { exports: {} };
    const ticketCode = ts.transpileModule(fs.readFileSync('lib/implementation-ticket-creation.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
    new Function('module', 'exports', 'require', ticketCode)(ticketModule, ticketModule.exports, name => dependencies[name]);
    dependencies['@/lib/implementation-ticket-creation'] = ticketModule.exports;
    const code = ts.transpileModule(fs.readFileSync('app/api/deals/[dealId]/ticket/route.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
    const module = { exports: {} };
    new Function('module', 'exports', 'require', code)(module, module.exports, name => { assert.ok(name in dependencies, name); return dependencies[name]; });
    const context = { params: Promise.resolve({ dealId: 'deal' }) };
    const post = (body = { orderId: '456' }) => module.exports.POST(new Request('https://example.test', { method: 'POST', body: JSON.stringify({ employee: '21', ...body }) }), context);
    const put = ticketId => module.exports.PUT(new Request('https://example.test', { method: 'PUT', body: JSON.stringify({ ticketId }) }), context);
    const get = () => module.exports.GET(new Request('https://example.test'), context);
    actor.ok = false; assert.equal((await get()).status, 401); assert.equal((await post()).status, 401); actor.ok = true;
    actor.user.email = 'other@example.test'; assert.equal((await post()).status, 403); actor.user.email = 'admin@example.test';
    const originalDeal = deal; deal = null; assert.equal((await get()).status, 404); deal = originalDeal;
    deal.calculator_inputs.quoteLayout = 'calculator'; assert.equal((await post()).status, 409); deal.calculator_inputs.quoteLayout = 'assets-expansion';
    deal.calculator_inputs.quoteLayout = 'miscellaneous'; assert.equal((await get()).status, 200);
    deal.calculator_inputs.quoteLayout = 'assets-expansion';
    deal.accepted_at = null; assert.equal((await post()).status, 409);
    actor.ok = false; assert.equal((await put('123')).status, 401); actor.ok = true;
    actor.user.email = 'other@example.test'; assert.equal((await put('123')).status, 403); actor.user.email = 'admin@example.test';
    for (const invalid of [null, true, '', '0', '-1', '1e3', {}, '9007199254740992']) assert.equal((await put(invalid)).status, 400);
    deal.smart_trade_relation_id = null;
    assert.equal((await put(' 123 ')).status, 200, 'link before approval without relation or order');
    assert.equal((await get()).body.ticketId, '123');
    assert.equal((await get()).body.orderId, null);
    assert.equal((await get()).body.pending, false);
    assert.equal((await put('123')).status, 200, 'same link is idempotent');
    assert.equal((await put('124')).status, 409, 'never overwrite another ticket');
    assert.equal((await post()).body.alreadyCreated, true);
    assert.equal(calls.length, 0, 'manual linking never creates an external ticket');
    await db.exec("delete from app_settings where key='deal-ticket:deal'");
    const linked = await Promise.all([put('123'), put('124')]);
    assert.equal(linked.filter(result => result.status === 200).length, 1);
    assert.equal(linked.filter(result => result.status === 409).length, 1);
    await db.exec("delete from app_settings where key='deal-ticket:deal'");
    deal.accepted_at = '2026-12-01';
    deal.smart_trade_relation_id = null; assert.equal((await post()).status, 400); deal.smart_trade_relation_id = 123;
    assert.equal((await post()).status, 400, 'orders must exist first');
    const batch = { status: 'pending', orders: [{ orderId: '456', reference: 'Module A' }, { orderId: '457', reference: 'Module B' }] };
    await db.query('insert into app_settings values ($1,$2,null)', ['deal-order:deal', JSON.stringify(batch)]);
    assert.deepEqual((await get()).body.orders, []);
    assert.equal((await post()).status, 400, 'a partial batch must not be used');
    batch.status = 'created'; await db.query('update app_settings set payload=$2 where key=$1', ['deal-order:deal', JSON.stringify(batch)]);
    assert.equal((await get()).body.orders.length, 2);
    for (const orderId of ['999', true, null, {}, '1e3']) assert.equal((await post({ orderId })).status, 400, 'reject arbitrary or invalid orders');
    assert.equal(calls.length, 0);
    assert.equal((await post({ orderId: '456', employee: undefined })).status, 400);
    assert.equal((await post({ orderId: '456', employee: '999' })).status, 400);
    const results = await Promise.all([post(), post()]);
    assert.ok(results.some(result => result.status === 201)); assert.equal(calls.length, 1);
    assert.deepEqual(calls[0], { name: 'Implementatie Smart Trade Module A', description: 'Consultancy', priority: 2, primaryLabel: 100, labels: [99,100], relation: 123, employee: 21, defaultWorkType: 17, billingOrder: 456, mainTask: { name: 'Consultancy', assignedTo: { team: 5 } } });
    assert.equal((await get()).body.ticketId, '987'); assert.equal((await get()).body.orderId, '456');
    assert.equal((await post()).body.alreadyCreated, true); assert.equal(calls.length, 1);
    await db.exec("delete from app_settings where key='deal-ticket:deal'");
    fail = true; assert.equal((await post()).status, 502);
    assert.equal((await get()).body.pending, true);
    assert.equal((await post()).status, 409);
    assert.equal((await post({ orderId: '456', retryConfirmed: true })).status, 409);
    await db.exec("update app_settings set payload=jsonb_set(payload,'{attemptedAt}',to_jsonb('2026-01-01T00:00:00Z'::text)) where key='deal-ticket:deal'");
    assert.equal((await post()).status, 409);
    fail = false;
    const retry = await Promise.all([post({ orderId: '456', retryConfirmed: true }), post({ orderId: '456', retryConfirmed: true })]);
    assert.ok(retry.some(result => result.status === 201)); assert.equal(calls.length, 3);

    // Unlink only the displayed, confirmed ticket; preserve the external ticket and audit.

    const unlink = expectedTicketId => module.exports.DELETE(new Request('https://example.test', { method: 'DELETE', body: JSON.stringify({ expectedTicketId }) }), context);
    const beforeUnlinkCalls = calls.length;
    actor.ok = false; assert.equal((await unlink('987')).status, 401); actor.ok = true;
    actor.user.email = 'other@example.test'; assert.equal((await unlink('987')).status, 403); actor.user.email = 'admin@example.test';
    for (const invalid of [undefined, null, true, '', '0', '1e3', {}]) assert.equal((await unlink(invalid)).status, 400);
    assert.equal((await unlink('111')).status, 409);
    const unlinks = await Promise.all([unlink('987'), unlink('987')]);
    assert.equal(unlinks.filter(result => result.status === 200).length, 1);
    assert.equal(unlinks.filter(result => result.status === 409).length, 1);
    assert.equal((await get()).body.ticketId, null);
    assert.equal((await get()).body.pending, false);
    assert.equal(calls.length, beforeUnlinkCalls, 'unlink must never call Troublefree');
    const audit = await db.query("select payload from app_settings where key like 'deal-ticket:deal:unlinked:%'");
    assert.equal(audit.rows.length, 1);
    assert.equal(audit.rows[0].payload.ticketId, '987');
    assert.equal(audit.rows[0].payload.unlinkedBy, 'admin');
    assert.ok(audit.rows[0].payload.unlinkedAt);
    assert.ok([200,201].includes((await post({ orderId: '457' })).status), 'a fresh ticket can be created after unlink');
    assert.equal(calls.at(-1).mainTask.assignedTo.team, 1, 'older development order is recognized by its quoted line');
    assert.equal(calls.length, beforeUnlinkCalls + 1);
    await db.query("update app_settings set payload=$2 where key=$1", ['deal-ticket:deal', JSON.stringify({ status: 'pending', attemptedAt: new Date().toISOString() })]);
    assert.equal((await unlink('987')).status, 409, 'never clear a pending creation');
    assert.equal((await get()).body.pending, true);
    assert.equal((await put('123')).status, 409, 'manual linking preserves pending creation');
  } finally { await db.close(); }
});
