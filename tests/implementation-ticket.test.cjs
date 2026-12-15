const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const { PGlite } = require('@electric-sql/pglite');

function loadOrderModule() {
  const module = { exports: {} };
  const code = ts.transpileModule(fs.readFileSync('lib/implementation-order.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  new Function('module', 'exports', code)(module, module.exports);
  return module.exports;
}

test('implementation tickets use server-side IDs, permissions and durable duplicate protection', async () => {
  const db = new PGlite();
  try {
    await db.exec("create table app_settings(key text primary key,payload jsonb,updated_at timestamptz); create table profiles(employee_relation_id bigint, full_name text, email text); insert into profiles values (21,'Consultant',null),(null,'Zonder ID',null); create table deals(id text primary key,smart_trade_relation_id bigint,package_name text,calculator_inputs jsonb); insert into deals(id,smart_trade_relation_id,package_name) select id,123,'Premium' from unnest(array['impl','uncertain','manual','another','billing-options','billing-multiple','unassigned','unassigned-with-selection']) id");
    let actor = { ok: true, user: { id: 'admin', email: 'admin@example.test' }, profile: { employee_relation_id: 21 } };
    let implementationId = 'impl';
    let assignedConsultantId = 'consultant';
    let legacyOrderId = '321';
    let calls = [];
    let fail = false;
    const nameModule = {exports:{}};
    new Function('module','exports',ts.transpileModule(fs.readFileSync('lib/implementation-ticket-name.ts','utf8'), {compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText)(nameModule,nameModule.exports);
    assert.equal(nameModule.exports.getImplementationTicketName('Implementatie Smart Trade Premium'), 'Implementatie Smart Trade Premium');
    assert.equal(nameModule.exports.getImplementationTicketName('Implementatie (Smart Trade Premium)'), 'Implementatie Smart Trade Premium');
    const dependencies = {
      '@/lib/implementation-ticket-name': nameModule.exports,
      '@/lib/implementation-order': loadOrderModule(),
      '@/lib/implementation-ticket-hours': { getImplementationTicketHours: async () => ({ workedHours: 12.5, workedDays: 12.5 / 6, hoursPerDay: 6 }) },
      'next/server': { NextResponse: { json: (body, init) => ({ body, ...init }) } },
      '@/lib/local-auth': { requireLocalUser: async () => actor },
      '@/lib/local-db': { query: (sql, values) => db.query(sql, values) },
      '@/lib/local-table': { executeLocalTableQuery: async () => ({ data: implementationId ? { id: implementationId, deal_id: implementationId, assigned_consultant_id: assignedConsultantId, smart_trade_order_id: legacyOrderId } : null }) },
      '@/lib/protected-admin': { isProtectedAdminEmail: email => email === 'admin@example.test' },
      '@/lib/smart-trade-pull-test': {
        getSmartTradePullHeaders: () => ({ Authorization: 'test', Company: 'test' }),
        fetchWithSmartTradeTimeout: async (url, headers, environment, request) => {
          calls.push({ url, payload: JSON.parse(request.body), method: request.method });
          if (fail) throw new Error('timeout');
          return new Response(JSON.stringify({ data: { id: 987 } }), { status: 201 });
        },
      },
    };
    const ticketModule = { exports: {} };
    const ticketCode = ts.transpileModule(fs.readFileSync('lib/implementation-ticket-creation.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
    new Function('module', 'exports', 'require', ticketCode)(ticketModule, ticketModule.exports, name => dependencies[name]);
    dependencies['@/lib/implementation-ticket-creation'] = ticketModule.exports;
    const code = ts.transpileModule(fs.readFileSync('app/api/implementations/[implementationId]/ticket/route.ts','utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
    const module = { exports: {} };
    new Function('module','exports','require',code)(module,module.exports,name => { assert.ok(name in dependencies); return dependencies[name]; });
    const post = (body) => module.exports.POST(new Request('https://example.test', { method: 'POST', body: JSON.stringify({ employee: '21', ...body }) }), { params: Promise.resolve({ implementationId: 'impl' }) });
    actor.ok = false; assert.equal((await post()).status,401); actor.ok = true;
    actor.user.email = 'other@example.test'; assert.equal((await post()).status,403); actor.user.email = 'admin@example.test';
    implementationId = null; assert.equal((await post()).status,404); implementationId = 'impl';
    assert.equal(calls.length,0);
    legacyOrderId = null; assert.equal((await post()).status,400, 'require an existing order');
    legacyOrderId = '321';
    assert.equal((await post({billingOrder:'999'})).status,400, 'reject another order');
    assert.equal((await post({billingOrder:true})).status,400);
    for (const employee of [undefined, true, '999', '1e3', '9007199254740992']) {
      assert.equal((await post({ employee })).status, 400);
    }
    assert.equal(calls.length, 0, 'reject missing or unconfigured employees before calling Troublefree');
    const results = await Promise.all([post(),post()]);
    assert.ok(results.some(r => r.status === 200)); assert.equal(calls.length,1);
    assert.deepEqual(calls[0], { url: 'https://my.troublefree.nl/v3/api/ticketing/tickets', method: 'POST', payload: { relation:123,employee:21,name:'Implementatie Smart Trade Premium',description:'Consultancy',labels:[99,100],primaryLabel:100,priority:2,defaultWorkType:17,billingOrder:321,mainTask:{name:'Consultancy',assignedTo:{team:5}} } });
    assert.equal((await post()).body.alreadyCreated,true); assert.equal(calls.length,1);
    implementationId = 'uncertain'; fail = true;
    assert.equal((await post()).status,502);
    assert.equal((await post()).status,409); assert.equal(calls.length,2);
    const context = { params: Promise.resolve({ implementationId: 'impl' }) };
    const put = (ticketId, expectedTicketId) => module.exports.PUT(new Request('https://example.test', {method:'PUT',body:JSON.stringify({ticketId,expectedTicketId})}), context);
    const get = () => module.exports.GET(new Request('https://example.test'),context);
    // A pending automatic creation must not be overwritten by a manual link.
    assert.equal((await put('555')).status,409);
    implementationId = 'manual';
    actor.ok=false; assert.equal((await get()).status,401); assert.equal((await put('555')).status,401); actor.ok=true;
    actor.user.email='other@example.test'; assert.equal((await put('555')).status,403); actor.user.email='admin@example.test';
    assert.deepEqual((await get()).body.employees.map(({ id, name }) => [Number(id), name]), [[21, 'Consultant']]);
    actor.user.email = 'other@example.test';
    assert.deepEqual((await get()).body.employees, []);
    actor.user.email = 'admin@example.test';
    assert.equal((await get()).body.ticketId,null);
    for (const invalid of [true,0,-1,'','abc','123.5',{},null,'1e3']) assert.equal((await put(invalid)).status,400);
    assert.equal((await put('555')).body.ticketId,'555');
    assert.equal((await get()).body.ticketId,'555');
    assert.equal((await put('555')).status,200);
    assert.equal((await put('777')).status,409);
    assert.equal((await post()).body.alreadyCreated,true);
    assert.equal(calls.length,2, 'linking an existing ticket must never create an external ticket');
    actor.user.email='other@example.test'; assert.equal((await put('15429','555')).status,403); actor.user.email='admin@example.test';
    assert.equal((await put('15429','17528')).status,409);
    assert.equal((await put('15429','555')).body.ticketId,'15429');
    assert.equal((await get()).body.ticketId,'15429');
    assert.equal((await put('999','555')).status,409);
    assert.equal(calls.length,2);
    implementationId = 'uncertain'; assert.equal((await put('15429','555')).status,409);
    implementationId = 'another';
    assert.equal((await get()).body.ticketId,null);
    const links = await Promise.all([put('111'),put('222')]);
    assert.equal(links.filter(result=>result.status===200).length,1);
    assert.equal(links.filter(result=>result.status===409).length,1);

    implementationId = 'uncertain';
    assert.equal((await post({retryConfirmed:true})).status,409, 'cannot retry an active or recent attempt');
    await db.exec("update app_settings set payload = jsonb_set(payload, '{attemptedAt}', to_jsonb('2026-01-01T00:00:00Z'::text)) where key = 'deal-ticket:uncertain'");
    assert.equal((await post()).status,409, 'old attempts still require confirmation');
    fail = false;
    const retries = await Promise.all([post({retryConfirmed:true}), post({retryConfirmed:true})]);
    assert.ok(retries.some(r => r.status === 200));
    assert.equal(calls.length,3, 'concurrent confirmed retries create only one ticket');
    assert.equal((await post({retryConfirmed:true})).body.alreadyCreated,true);
    assert.equal(calls.length,3, 'linked tickets cannot be retried');


    // Unlink only the displayed, confirmed ticket; preserve the external ticket and audit.
    implementationId = 'uncertain';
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
    const audit = await db.query("select payload from app_settings where key like 'deal-ticket:uncertain:unlinked:%'");
    assert.equal(audit.rows.length, 1);
    assert.equal(audit.rows[0].payload.ticketId, '987');
    assert.equal(audit.rows[0].payload.unlinkedBy, 'admin');
    assert.ok(audit.rows[0].payload.unlinkedAt);
    assert.ok([200,201].includes((await post({retryConfirmed:true})).status), 'a fresh ticket can be created after unlink');
    assert.equal(calls.length, beforeUnlinkCalls + 1);
    await db.query("update app_settings set payload=$2 where key=$1", ['deal-ticket:uncertain', JSON.stringify({ status: 'pending', attemptedAt: new Date().toISOString() })]);
    assert.equal((await unlink('987')).status, 409, 'never clear a pending creation');
    assert.equal((await get()).body.pending, true);
    implementationId = 'billing-options';
    legacyOrderId = '321, 322';
    assert.equal((await post()).status,400, 'never guess between multiple legacy orders');
    let billingStatus = await get();
    assert.deepEqual(billingStatus.body.orders.map(order => order.orderId), ['321','322']);
    const batch = {status:'pending',orders:[{orderId:'700',reference:'Module'}]};
    await db.query('insert into app_settings(key,payload) values ($1,$2)', ['deal-order:billing-options',JSON.stringify(batch)]);
    assert.equal((await post({billingOrder:'700'})).status,400, 'block partial order batches');
    assert.equal((await get()).body.orders.length,0);
    batch.status='created';
    await db.query('update app_settings set payload=$2 where key=$1',['deal-order:billing-options',JSON.stringify(batch)]);
    assert.equal((await post({billingOrder:'321'})).status,400,'stored batch is authoritative');
    assert.equal((await post()).status,200,'one completed batch order is selected automatically');
    assert.equal(calls.at(-1).payload.billingOrder,700);
    assert.equal((await get()).body.billingOrder,700);
    implementationId='billing-multiple';
    batch.orders.push({orderId:'701',reference:'Module 2'});
    batch.requestedOrders = [
      { reference: 'Module', lines: [{ article: 782 }] },
      { reference: 'Module 2', lines: [{ article: 390 }] },
    ];
    await db.query('insert into app_settings(key,payload) values ($1,$2)', ['deal-order:billing-multiple',JSON.stringify(batch)]);
    assert.equal((await post()).status,400);
    assert.equal((await post({billingOrder:'701'})).status,200);
    assert.equal(calls.at(-1).payload.billingOrder,701);
    assert.equal(calls.at(-1).payload.name,'Implementatie Smart Trade Module 2');
    assert.equal(calls.at(-1).payload.contractOrder,undefined);
    for (const call of calls) {
      assert.equal(call.payload.employee, 21);
      assert.deepEqual(call.payload.mainTask.assignedTo, {team: call.payload.billingOrder === 701 ? 1 : 5});
    }

    assignedConsultantId = null;
    implementationId = 'unassigned';
    legacyOrderId = '321';
    assert.equal((await get()).body.employeeRequired, false);
    assert.deepEqual((await get()).body.employees, []);
    assert.equal((await post({ employee: undefined })).status, 200);
    assert.equal(Object.hasOwn(calls.at(-1).payload, 'employee'), false);
    assert.deepEqual(calls.at(-1).payload.mainTask.assignedTo, {team:5});
    implementationId = 'unassigned-with-selection';
    assert.equal((await post({ employee: '21' })).status, 200);
    assert.equal(Object.hasOwn(calls.at(-1).payload, 'employee'), false);
  } finally { await db.close(); }
});
