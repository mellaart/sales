const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const ts=require('typescript');const {PGlite}=require('@electric-sql/pglite');
function load(file,deps={}){const m={exports:{}};new Function('module','exports','require',ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(m,m.exports,n=>{assert.ok(n in deps,n);return deps[n];});return m.exports;}
test('expansion assets include only purchased lines, never base licences',()=>{
 const {buildDealAssetPlan}=load('lib/deal-assets.ts');
 const deal={package_key:'basic',package_name:'Basic',modules:[],calculator_inputs:{quoteLayout:'assets-expansion',assetsExpansion:{lines:[{group:'Klantenportaal',label:'Smart Trade - Facturen betalen',quantity:1,cadence:'monthly'}]}}};
 const plan=buildDealAssetPlan(deal);assert.equal(plan.items.length,1);assert.equal(plan.items[0].source,'Klantenportaal');assert.ok(plan.items[0].assetClassId>0);
 deal.calculator_inputs.assetsExpansion.lines=[{group:'Pakket',label:'Pakketadvies: Basic naar Premium',quantity:1,cadence:'monthly'}];assert.equal(buildDealAssetPlan(deal).items.length,0);assert.equal(buildDealAssetPlan(deal).warnings.length,1);
 deal.calculator_inputs.assetsExpansion.lines=[{group:'Gebruikers',label:'Smart Trade Basic Extra gebruiker',quantity:2,cadence:'monthly'}];assert.equal(buildDealAssetPlan(deal).items.length,2);
});
test('deal order requires acceptance, preview is read-only and ambiguous creation cannot repeat',async()=>{
 const db=new PGlite();try{
 await db.exec('create table app_settings(key text primary key,payload jsonb,updated_at timestamptz);create table implementations(id text,deal_id text,smart_trade_order_id text);create table profiles(id text,employee_relation_id int);insert into profiles values (\'actor\',21)');
 let accepted=null,calls=0,fail=false,amount=100;
 const trade={'getSmartTradePullConfig':()=>({baseUrl:'https://example.test'}),getSmartTradePullHeaders:()=>({}),fetchWithSmartTradeTimeout:async()=>{calls++;if(fail)throw new Error('timeout');return new Response(JSON.stringify({data:{id:444}}));}};
 const batch=load('lib/implementation-order-batch.ts',{'@/lib/local-db':{query:(s,v)=>db.query(s,v)},'@/lib/smart-trade-pull-test':trade});
 const api=load('app/api/deals/[dealId]/order/route.ts',{
 '@/lib/implementation-order-batch':batch,
 '@/lib/admin-api':{getServiceClient:()=>null},
 '@/lib/price-settings-storage':{readStoredPricingConfig:async()=>({pricingConfig:{modules:[],packages:[]}})},
 '@/lib/deal-relation':load('lib/deal-relation.ts'),
 'next/server':{NextResponse:{json:(body,init)=>({body,...init})}},'@/lib/local-auth':{requireLocalUser:async()=>({ok:true,user:{id:'actor',email:'admin'},profile:{}})},'@/lib/local-db':{query:(s,v)=>db.query(s,v)},'@/lib/local-table':{executeLocalTableQuery:async()=>({data:{id:'deal',accepted_at:accepted,smart_trade_relation_id:123,implementation_total:amount,calculator_inputs:{},package_name:'Basic'}})},'@/lib/protected-admin':{isProtectedAdminEmail:()=>true},'@/lib/implementation-order':load('lib/implementation-order.ts'),'@/lib/smart-trade-pull-test':{getSmartTradePullConfig:()=>({baseUrl:'https://example.test'}),getSmartTradePullHeaders:()=>({}),fetchWithSmartTradeTimeout:async()=>{calls++;if(fail)throw new Error('timeout');return new Response(JSON.stringify({data:{id:444}}));}}});
 const context={params:Promise.resolve({dealId:'deal'})};const post=mode=>api.POST(new Request('https://example.test',{method:'POST',body:JSON.stringify({mode})}),context);
 assert.equal((await post('create')).status,409);accepted='date';amount=0;assert.equal((await post('create')).status,409);amount=100;
 assert.equal((await post('preview')).body.total,100);assert.equal(calls,0);
 const results=await Promise.all([post('create'),post('create')]);assert.equal(calls,1);assert.equal(results.filter(r=>r.status===201).length,1);
 assert.equal((await post('create')).status,409);
 await db.exec('delete from app_settings');fail=true;assert.equal((await post('create')).status,502);assert.equal((await post('create')).status,409);assert.equal(calls,2);
 }finally{await db.close();}
});

test('existing expansion relation is reused; explicit links win and invalid IDs are rejected',()=>{
 const {getDealRelationId}=load('lib/deal-relation.ts');
 const deal={smart_trade_relation_id:null,calculator_inputs:{assetsExpansion:{relationId:'2506'}}};
 assert.equal(getDealRelationId(deal),2506);
 assert.equal(getDealRelationId({...deal,smart_trade_relation_id:77}),77);
 for(const invalid of ['',0,-1,true,'abc','12.5',null])assert.equal(getDealRelationId({calculator_inputs:{assetsExpansion:{relationId:invalid}}}),null);
 assert.equal(getDealRelationId({}),null);
});

test('approved deals wait for a relation, create orders before the ticket, and safely resume partial work', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create table app_settings(key text primary key, payload jsonb, updated_at timestamptz not null default now());
      create table profiles(id text primary key, email text, employee_relation_id int);
      create table deals(id text primary key, user_id text, accepted_at timestamptz, smart_trade_relation_id int,
        package_name text, implementation_total int, calculator_inputs jsonb, modules jsonb);
      create table deal_approvals(id text primary key, deal_id text, token_version int, status text, accepted_at timestamptz, snapshot_hash text);
      create table customer_intakes(deal_id text);
      create table implementations(id text primary key, deal_id text, assigned_consultant_id text, smart_trade_order_id text, smart_trade_order_pending_at timestamptz,
        smart_trade_order_created_at timestamptz, updated_at timestamptz, progress jsonb);
      insert into profiles values ('sales','sales@example.test',21), ('consultant','consultant@example.test',null);
      insert into deals values ('deal','sales','2026-12-15T10:00:00.123456Z',null,'Premium',100,'{}','[]');
      insert into deal_approvals values ('approval','deal',1,'accepted','2026-12-15T10:00:00.123456Z','100');
      insert into implementations(id,deal_id) values ('impl','deal');
    `);
    const calls = [];
    let ticketAllowed = false;
    let orderProject = null;
    let writeProject = false;
    const trade = {
      getSmartTradePullConfig: () => ({ baseUrl: 'https://example.test' }),
      getSmartTradePullHeaders: () => ({}),
      fetchWithSmartTradeTimeout: async (url, headers, environment, request = { method: 'GET' }) => {
        calls.push({ url, method: request.method, body: request.body && JSON.parse(request.body) });
        if (url.endsWith('/orders')) return Response.json({ data: { id: 444 } });
        if (url.endsWith('/orders/444?include=project')) {
          if (request.method === 'PUT' && writeProject) orderProject = JSON.parse(request.body).project;
          return Response.json({ data: { id: 444, project: orderProject ? { id: orderProject } : null } });
        }
        return ticketAllowed ? Response.json({ data: { id: 456 } }) : new Response(null, { status: 403 });
      },
    };
    const dbApi = { query: (sql, args) => db.query(sql, args), createId: require('node:crypto').randomUUID };
    const queue = load('lib/deal-fulfillment-queue.ts', { '@/lib/local-db': dbApi });
    const planningDeliveries = [];
    const worker = load('lib/approved-deal-fulfillment.ts', {
      '@/lib/admin-api': { getServiceClient: () => null },
      '@/lib/deal-approval-notification': { deliverPendingApprovalNotifications: async (key) => {
        planningDeliveries.push({ key, state: await queue.getDealFulfillmentStatus('deal') });
      } },
      '@/lib/deal-approval-server': { snapshotHashFromDeal: deal => String(deal.implementation_total) },
      '@/lib/deal-relation': load('lib/deal-relation.ts'),
      '@/lib/implementation-order': load('lib/implementation-order.ts'),
      '@/lib/implementation-order-batch': load('lib/implementation-order-batch.ts', { '@/lib/local-db': dbApi, '@/lib/smart-trade-pull-test': trade }),
      '@/lib/implementation-ticket-creation': load('lib/implementation-ticket-creation.ts', {
        '@/lib/local-db': dbApi, '@/lib/smart-trade-pull-test': trade, '@/lib/implementation-ticket-name': load('lib/implementation-ticket-name.ts'),
        '@/lib/implementation-order': load('lib/implementation-order.ts'),
      }),
      '@/lib/local-db': dbApi,
      '@/lib/price-settings-storage': { readStoredPricingConfig: async () => ({ pricingConfig: { modules: [], packages: [] } }) },
      '@/lib/protected-admin': { PROTECTED_ADMIN_EMAILS: ['admin@example.test'] },
      '@/lib/quote-layouts': load('lib/quote-layouts.ts'),
    });
    const approval = (await db.query('select * from deal_approvals')).rows[0];
    const reschedule = () => db.exec("update app_settings set updated_at=now()-interval '6 minutes' where key like 'deal-fulfillment:%'");
    const current = () => queue.getDealFulfillmentStatus('deal');
    await db.transaction(tx => queue.queueDealFulfillment(tx, approval, 'sales'));
    assert.equal((await current()).status, 'queued');
    await worker.processApprovedDeals({ approvalId: 'approval' });
    assert.match((await current()).message, /klantrelatie/);
    assert.deepEqual(calls, []);

    await db.exec("update deals set smart_trade_relation_id=123 where id='deal'");
    await reschedule();
    await Promise.all([worker.processApprovedDeals(), worker.processApprovedDeals({ dealId: 'deal' })]);
    assert.equal(calls.length, 2);
    assert.equal(calls[0].body.debtor, 123);
    assert.equal(calls[0].body.employee, 21);
    assert.equal(calls[1].body.billingOrder, 444);
    assert.equal(calls[1].body.mainTask.assignedTo.team, 5);
    assert.equal(Object.hasOwn(calls[1].body, 'employee'), false, 'new implementation without an assigned consultant creates an unassigned ticket');
    assert.equal((await current()).status, 'waiting');
    assert.deepEqual((await current()).orderIds, ['444']);
    assert.equal((await db.query("select smart_trade_order_id from implementations where id='impl'")).rows[0].smart_trade_order_id, '444');

    ticketAllowed = true;
    await db.exec("update implementations set assigned_consultant_id='consultant'");
    await reschedule();
    await worker.processApprovedDeals();
    assert.match((await current()).message, /medewerker relatie-ID/);
    assert.equal(calls.length, 2, 'an assigned consultant without an employee ID waits for configuration');
    await db.exec("update profiles set employee_relation_id=22 where id='consultant'");
    await reschedule();
    await worker.processApprovedDeals();
    assert.equal((await current()).status, 'waiting', 'an acknowledged update still needs read-back confirmation');
    assert.equal((await current()).ticketId, '456');
    assert.match((await current()).message, /Project op verkooporder 444/);
    assert.deepEqual(planningDeliveries, []);
    assert.equal(calls.length, 6);
    assert.equal(calls[2].body.employee, 22);
    assert.equal(calls[4].method, 'PUT');
    assert.deepEqual(calls[4].body, { project: 456 });

    orderProject = 987;
    await reschedule();
    await worker.processApprovedDeals();
    assert.equal((await current()).status, 'waiting');
    assert.equal(calls.length, 7, 'a different project on the order is preserved');
    assert.equal(orderProject, 987);

    orderProject = null;
    writeProject = true;
    await reschedule();
    await worker.processApprovedDeals();
    assert.deepEqual(await current(), { status: 'done', orderIds: ['444'], ticketId: '456', message: undefined });
    assert.deepEqual(planningDeliveries, [{
      key: 'deal-approval-notification:planning:approval:1',
      state: { status: 'done', orderIds: ['444'], ticketId: '456', message: undefined },
    }]);
    assert.equal(orderProject, 456);
    assert.deepEqual(calls.slice(7).map(call => call.method), ['GET', 'PUT', 'GET'], 'retry only updates the existing order');
    await worker.processApprovedDeals();
    assert.equal(calls.length, 10, 'confirmed work is never repeated');

    await db.exec("update deal_approvals set token_version=2; update deals set implementation_total=200");
    await db.transaction(tx => queue.queueDealFulfillment(tx, { ...approval, token_version: 2 }, 'consultant'));
    await worker.processApprovedDeals();
    assert.deepEqual((await db.query("select payload->>'status' as status from app_settings where key='deal-fulfillment:approval:2'")).rows, [{ status: 'stale' }]);
    assert.equal(calls.length, 10, 'changed offers do not generate external orders');

    await db.exec("delete from app_settings where key in ('deal-order:deal','deal-ticket:deal'); update implementations set smart_trade_order_id=null; update deal_approvals set token_version=3, snapshot_hash='100'");
    orderProject = null;
    await db.query("update deals set implementation_total=100, calculator_inputs=$1", [JSON.stringify({
      quoteLayout: 'miscellaneous',
      assetsExpansion: { lines: [{ group: 'Diversen', cadence: 'once', miscellaneousKind: 'development', quantity: 1, label: 'Koppeling op maat', amount: 100 }] },
    })]);
    await db.transaction(tx => queue.queueDealFulfillment(tx, { ...approval, token_version: 3 }, 'sales'));
    await worker.processApprovedDeals();
    assert.equal(calls.length, 15);
    assert.equal(calls[10].body.lines[0].article, 390);
    assert.equal(calls[11].body.mainTask.assignedTo.team, 1);
    assert.equal(orderProject, 456);
  } finally { await db.close(); }
});
