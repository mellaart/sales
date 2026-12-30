const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const { PGlite } = require('@electric-sql/pglite');
function load(file, dependencies, extra = '') {
  const code = ts.transpileModule(fs.readFileSync(file,'utf8') + extra, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  new Function('module','exports','require',code)(module,module.exports,name => name in dependencies ? dependencies[name] : name === '@/lib/protected-admin' ? load('lib/protected-admin.ts',{}) : require(name));
  return module.exports;
}
const { queueDealPlanningNotification } = load('lib/deal-planning-notification.ts', {
  '@/lib/admin-api': { getServiceClient: () => ({}) },
  '@/lib/asset-expansions': load('lib/asset-expansions.ts', {}),
  '@/lib/price-settings-storage': { readStoredPricingConfig: async () => ({ pricingConfig: {
    planningModuleKeys: ['rapportage'],
    modules: [{ key: 'rapportage', name: 'Rapportage', workItems: ['Rapporten instellen'] }, { key: 'postnl', name: 'PostNL' }],
  } }) },
});

test('stored pricing preserves planning selections and defaults to no selected modules', () => {
  const { normalizePricingConfig } = load('lib/price-config.ts', {
    '@/lib/pricing': load('lib/pricing.ts', {}),
    '@/lib/development-lines': load('lib/development-lines.ts', {}),
  });
  assert.deepEqual(normalizePricingConfig({}).planningModuleKeys, []);
  const saved = normalizePricingConfig({ planningModuleKeys: ['rapportage', 'rapportage', 'unknown'] });
  assert.deepEqual(normalizePricingConfig(JSON.parse(JSON.stringify(saved))).planningModuleKeys, ['rapportage']);
});

test('planning mail is queued for selected modules and standalone miscellaneous work', async () => {
  const db = new PGlite();
  try {
    await db.exec(`create table app_settings(key text primary key, payload jsonb, updated_at timestamptz default now());
      create table deals(id text primary key, user_id text, sales_name text);
      create table profiles(id text primary key, full_name text, email text);
      create table implementations(id text primary key, deal_id text, smart_trade_order_id text);
      create table audit_log(id integer primary key, actor_id text, actor_name text, action text, entity_type text, entity_id text);
      insert into deals values ('deal', 'consultant', 'Huidige consultant'), ('legacy', 'jesper', 'Oorspronkelijke salesnaam');
      insert into profiles values ('consultant', 'Huidige consultant', 'consultant@example.test'), ('jesper', 'Jesper', 'Jesper@smarttrade.nl');
      insert into audit_log values
        (1, null, 'Systeem', 'insert', 'deals', 'deal'),
        (2, 'maker', 'Offertemaker', 'insert', 'deals', 'deal'),
        (3, 'approver', 'Akkoordgever', 'manual_approval', 'deals', 'deal');`);
    const approval = { id: 'approval', token_version: 1, accepted_at: '2026-12-11T09:00:00Z' };
    const deal = { id: 'deal', customer_name: 'Voorbeeld BV', quote_title: 'Uitbreiding', modules: [{ key: 'rapportage', qty: 1 }] };
    const quote = (lines) => ({ assetsExpansion: { administrationName: 'Vestiging Noord', lines } });
    const modules = [{ group: 'Modules', label: 'Module-uitbreiding: Rapportage' }];
    const miscellaneous = [{ group: 'Diversen', label: 'Consultancy op locatie', amount: 0 }];
    assert.equal(await queueDealPlanningNotification(db, { ...deal, calculator_inputs: { quoteLayout: 'standard' } }, approval), null);
    assert.equal(await queueDealPlanningNotification(db, {
      ...deal, modules: [{ key: 'postnl', qty: 1 }], calculator_inputs: quote([...modules, ...miscellaneous]),
    }, approval), null);

    const eligible = { ...deal, calculator_inputs: quote(modules) };
    const moduleKey = await queueDealPlanningNotification(db, eligible, approval);
    assert.equal(await queueDealPlanningNotification(db, eligible, approval), moduleKey);
    await db.exec(`insert into app_settings(key, payload) values ('deal-fulfillment:approval:1', '{"status":"processing"}')`);
    await queueDealPlanningNotification(db, { ...deal, id: 'legacy', modules: [], calculator_inputs: quote(miscellaneous) },
      { ...approval, id: 'miscellaneous' }, 'without_approval');

    let unavailable = true;
    const messages = [];
    const notifications = load('lib/deal-approval-notification.ts', {
      '@/lib/local-db': { query: (sql, args) => db.query(sql, args) },
      '@/lib/customer-intake-notification': { sendWithSendmail: async (_path, _sender, message) => {
        if (unavailable) throw new Error('mail unavailable');
        messages.push(message);
      } },
    });
    assert.deepEqual(await notifications.deliverPendingApprovalNotifications(moduleKey), { sent: 0, failed: 0 });
    assert.equal((await db.query("select payload->>'status' as status from app_settings where key = $1", [moduleKey])).rows[0].status, 'pending');
    assert.deepEqual(await notifications.deliverPendingApprovalNotifications(), { sent: 0, failed: 1 });
    await db.exec(`update app_settings set payload = '{"status":"done","ticketId":"456","orderIds":["444","445"]}' where key = 'deal-fulfillment:approval:1'`);
    unavailable = false;
    await Promise.all([notifications.deliverPendingApprovalNotifications(), notifications.deliverPendingApprovalNotifications()]);
    assert.equal(messages.length, 2);
    for (const message of messages) assert.match(message, /To: planning@troublefree\.nl/);
    const bodies = messages.map((message) => Buffer.from(message.split('\r\n\r\n')[1], 'base64').toString());
    const moduleMail = bodies.find((body) => body.includes('Rapporten instellen'));
    assert.match(moduleMail, /^Hoi Planning,\n\nWillen jullie de onderstaande werkzaamheden inplannen\?/);
    assert.match(moduleMail, /Medewerker: Offertemaker/);
    assert.match(moduleMail, /\/deals\/deal/);
    assert.match(moduleMail, /Vestiging Noord/);
    assert.match(moduleMail, /Alvast bedankt!/);
    assert.match(moduleMail, /Ticketnummer: 456 · https:\/\/troublefree\.app\.smarttrade\.nl\/v3\/redesign\/ticket\/456\/edit/);
    for (const id of ['444', '445']) assert.ok(moduleMail.includes(`Ordernummer: ${id} · https://troublefree.app.smarttrade.nl/v3/redesign/order/${id}/edit`));
    assert.match(messages[bodies.indexOf(moduleMail)], /Cc: jesper@smarttrade\.nl, consultant@example\.test\r\n/);
    const miscMail = bodies.find((body) => body.includes('Consultancy op locatie'));
    assert.match(miscMail, /Medewerker: Oorspronkelijke salesnaam/);
    assert.match(miscMail, /Doorgaan zonder akkoord/);
    assert.match(miscMail, /Ticketnummer: nog niet beschikbaar/);
    assert.match(miscMail, /Ordernummer: nog niet beschikbaar/);
    assert.match(messages[bodies.indexOf(miscMail)], /Cc: jesper@smarttrade\.nl\r\n/);
  } finally { await db.close(); }
});

test('approval notifications survive mail failures, retry and avoid concurrent duplicates', async () => {
  const db = new PGlite();
  try {
    await db.exec("create table app_settings(key text primary key, payload jsonb, updated_at timestamptz default now())");
    let fail = true; let sends = 0; let message;
    const notifications = load('lib/deal-approval-notification.ts', {
      '@/lib/local-db': { query: (sql, args) => db.query(sql,args) },
      '@/lib/customer-intake-notification': { sendWithSendmail: async (path,sender,text) => { if(fail) throw new Error('mail unavailable'); sends++; message=text; } },
    });
    await db.query('insert into app_settings values ($1,$2,now())', ['deal-approval-notification:approval:1', JSON.stringify({status:'pending',dealId:'deal',customerName:'Voorbeeld BV',name:'Klant',email:'klant@example.test',acceptedAt:'2026-09-16T09:05:00Z'})]);
    assert.deepEqual(await notifications.deliverPendingApprovalNotifications(),{sent:0,failed:1});
    assert.equal((await db.query('select payload from app_settings')).rows[0].payload.status,'failed');
    fail=false;
    await Promise.all([notifications.deliverPendingApprovalNotifications(),notifications.deliverPendingApprovalNotifications()]);
    assert.equal(sends,1);
    assert.match(Buffer.from(message.split('\r\n\r\n')[1].replace(/\s/g,''),'base64').toString(),/Klant: Voorbeeld BV/);
    assert.deepEqual(await notifications.deliverPendingApprovalNotifications(),{sent:0,failed:0});
    assert.equal(sends,1);
    await db.query('insert into app_settings values ($1,$2,now())', ['deal-approval-notification:telephone:approval:1', JSON.stringify({status:'pending',method:'telephone_override',reason:'Klant bevestigt morgen',quoteTitle:'Uitbreiding',dealId:'deal',customerName:'Voorbeeld BV',name:'Consultant',email:'consultant@example.test',acceptedAt:'2026-09-16T09:05:00Z'})]);
    assert.deepEqual(await notifications.deliverPendingApprovalNotifications(),{sent:1,failed:0});
    assert.match(message,/To: Jesper@smarttrade.nl/);
    const body=Buffer.from(message.split('\r\n\r\n')[1].replace(/\s/g,''),'base64').toString();
    assert.match(body,/Reden: Klant bevestigt morgen/); assert.match(body,/deals\/deal/); assert.match(body,/Naam: Consultant/);
  } finally { await db.close(); }
});

test('acceptance saves both statuses and durable mail before attempting delivery', async () => {
  const db = new PGlite();
  try {
    await db.exec(`create table app_settings(key text primary key,payload jsonb,updated_at timestamptz default now());
      create table deals(id text primary key,user_id text,customer_name text,quote_title text,contact_name text,package_name text,total_users int,monthly_total numeric,implementation_total numeric,sales_name text,modules jsonb,calculator_inputs jsonb,accepted_at timestamptz,accepted_by_name text,accepted_by_email text,approval_expires_at timestamptz);
      create table deal_approvals(id text primary key,deal_id text,status text,token_version int,snapshot_hash text,quote_snapshot jsonb,expires_at timestamptz,accepted_at timestamptz,accepted_by_name text,accepted_by_email text,accepted_ip text,accepted_user_agent text,updated_at timestamptz);`);
    const development = load('lib/development-lines.ts',{});
    let deliveryCalls=0;
    const approvalModule = load('lib/deal-approval-server.ts',{
      '@/lib/local-auth':{},
      '@/lib/protected-admin':{isProtectedAdminEmail:()=>false},
      '@/lib/local-db':{query:(sql,args)=>db.query(sql,args),withTransaction: callback=>db.transaction(tx=>callback(tx))},
      '@/lib/development-lines':development,
      '@/lib/deal-fulfillment-queue':load('lib/deal-fulfillment-queue.ts',{'@/lib/local-db':{}}),
      '@/lib/admin-tool-licenses':{...load('lib/admin-tool-licenses.ts', {'@/lib/local-db':{},'@/lib/deal-relation':load('lib/deal-relation.ts'),'@/lib/smart-trade-api':{}}),syncLicenseIncreases:async()=>{}},
      '@/lib/deal-approval-notification':{deliverPendingApprovalNotifications:async()=>{deliveryCalls++;throw new Error('mail failure')}},
      '@/lib/deal-planning-notification':{queueDealPlanningNotification},
    }, '\nexport const testHash = snapshotHashFromDeal;');
    const deal={id:'deal',user_id:'sales',customer_name:'Voorbeeld BV',quote_title:'Uitbreiding',package_name:'Uitbreiding',monthly_total:30.15,implementation_total:0,total_users:0,modules:[{key:'rapportage',qty:1}],calculator_inputs:{assetsExpansion:{relationId:22,lines:[{group:'Gebruikers',label:'Smart Trade Basic Extra gebruiker',quantity:2,cadence:'monthly'}]}}};
    await db.query('insert into deals(id,user_id,customer_name,quote_title,package_name,monthly_total,implementation_total,total_users,modules,calculator_inputs) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',[deal.id,deal.user_id,deal.customer_name,deal.quote_title,deal.package_name,deal.monthly_total,0,0,JSON.stringify(deal.modules),JSON.stringify(deal.calculator_inputs)]);
    await db.query("insert into deal_approvals(id,deal_id,status,token_version,snapshot_hash,quote_snapshot,expires_at) values ('approval','deal','open',1,$1,'{}',now()+interval '1 day')",[approvalModule.testHash(deal)]);
    const request=new Request('https://example.test');
    const result=await approvalModule.acceptPublicDealApproval(request,'approval',1,{name:'Klant',email:'klant@example.test'});
    assert.equal(result.status,'accepted');
    assert.equal((await db.query("select payload from app_settings where key='deal-fulfillment:approval:1'")).rows[0].payload.actorId,'sales');
    assert.equal((await db.query('select accepted_by_name from deals')).rows[0].accepted_by_name,'Klant');
    assert.equal((await db.query("select payload from app_settings where key='deal-approval-notification:approval:1'")).rows[0].payload.status,'pending');
    assert.deepEqual((await db.query("select payload from app_settings where key='deal-approval-notification:planning:approval:1'")).rows[0].payload.planning.work,['Rapportage','  - Rapporten instellen']);
    await approvalModule.acceptPublicDealApproval(request,'approval',1,{name:'Other',email:'other@example.test'});
    assert.equal((await db.query('select count(*) from app_settings')).rows[0].count,4);
    assert.equal((await db.query("select payload from app_settings where key='admin-tool-license:deal'")).rows[0].payload.quantity,2);
    assert.equal((await db.query('select accepted_by_name from deals')).rows[0].accepted_by_name,'Klant');
    assert.equal(deliveryCalls,3);
    // Restore the denormalized deal status without changing the recorded consent.
    await db.exec("update deals set accepted_at = null, accepted_by_name = null, accepted_by_email = null");
    // The intentionally failing mail transport is allowed to report a recovery failure.
    await assert.rejects(() => approvalModule.recoverAcceptedDealApproval('approval',1), /mail failure/);
    assert.equal((await db.query('select accepted_by_name from deals')).rows[0].accepted_by_name,'Klant');
    assert.equal((await db.query('select count(*) from app_settings')).rows[0].count,4);
    assert.equal((await db.query("select payload from app_settings where key='admin-tool-license:deal'")).rows[0].payload.quantity,2);
    await db.exec("update deals set monthly_total = 50");
    await assert.rejects(() => approvalModule.recoverAcceptedDealApproval('approval',1), /gewijzigd/);
  } finally { await db.close(); }
});

test('manual notifications identify the recorded approval and explain why', () => {
 const {approvalNotificationMessage}=load('lib/deal-approval-notification.ts',{'@/lib/local-db':{},'@/lib/customer-intake-notification':{}});
 for (const [method,buttonLabel,heading] of [['telephone','Telefonisch akkoord vastleggen','Telefonisch akkoord vastgelegd'],['without_approval','Zonder akkoord doorzetten','Doorgaan zonder akkoord van de klant'],['manual','Handmatig akkoord vastleggen','Handmatig akkoord vastgelegd']]) {
  const message=approvalNotificationMessage({method,buttonLabel,reason:'Toelichting medewerker',dealId:'deal',customerName:'Klant',acceptedAt:'2026-12-11T09:00:00Z',name:'Medewerker',email:'test@example.test'},'Jesper@smarttrade.nl','sender@example.test');
  const body=Buffer.from(message.split('\r\n\r\n')[1].replace(/\s/g,''),'base64').toString();
  assert.ok(body.includes(`Gebruikte knop: ${buttonLabel}`));assert.match(body,/Reden: Toelichting medewerker/);
  assert.ok(body.includes(heading));
 }
});

test('queued manual notifications for Erik are suppressed for current and legacy registrations', async () => {
 const db=new PGlite();try {
  await db.exec("create table app_settings(key text primary key,payload jsonb,updated_at timestamptz default now())");
  let sends=0;
  const notifications=load('lib/deal-approval-notification.ts',{'@/lib/local-db':{query:(sql,args)=>db.query(sql,args)},'@/lib/customer-intake-notification':{sendWithSendmail:async()=>{sends++;}}});
  for(const method of ['manual','telephone','without_approval','telephone_override']) {
   await db.query('insert into app_settings(key,payload) values($1,$2)',[`deal-approval-notification:${method}`,JSON.stringify({status:'failed',method,email:' Erik@Smarttrade.nl ',dealId:'deal'})]);
  }
  assert.deepEqual(await notifications.deliverPendingApprovalNotifications(),{sent:0,failed:0});
  assert.equal(sends,0);
  assert.ok((await db.query('select payload from app_settings')).rows.every(row=>row.payload.status==='suppressed'));
 } finally {await db.close();}
});


test('manual mail includes every saved quote line with quantities, billing periods and extras', () => {
 const {approvalNotificationMessage}=load('lib/deal-approval-notification.ts',{'@/lib/local-db':{},'@/lib/customer-intake-notification':{}});
 for (const method of ['manual','telephone','without_approval']) {
  const message=approvalNotificationMessage({method,dealId:'deal',customerName:'Klant',acceptedAt:'2026-12-14T09:00:00Z',name:'Medewerker',email:'test@example.test',quoteDetails:{monthlyTotal:30,implementationTotal:150,calculatorInputs:{assetsExpansion:{administrationName:'Vestiging Noord',lines:[{label:'Extra gebruiker',quantity:2,amount:30,cadence:'monthly'},{label:'Servicekosten',quantity:1,amount:120,cadence:'annual'},{label:'Installatie & uitleg',quantity:1,amount:100,cadence:'once'},{label:'Gratis accessoire',quantity:1,amount:0,cadence:'once'}]},includeTravelCosts:true,travelCostTotal:50,developmentHourlyRate:135,developmentLines:[{description:'Koppeling op maat',hours:1.5},{description:'Niet geoffreerd',hours:0}]}}},'Jesper@smarttrade.nl','sender@example.test');
  const body=Buffer.from(message.split('\r\n\r\n')[1].replace(/\s/g,''),'base64').toString().replace(/\u00a0/g,' ');
  assert.match(body,/Administratie: Vestiging Noord/);
  assert.match(body,/2x Extra gebruiker: € 30,00 per maand/);
  assert.match(body,/1x Servicekosten: € 120,00 per jaar/);
  assert.match(body,/1x Installatie & uitleg: € 100,00 eenmalig/);
  assert.match(body,/1x Gratis accessoire: € 0,00 eenmalig/);
  assert.match(body,/Reiskosten: € 50,00 eenmalig/);
  assert.match(body,/1,5 uur Koppeling op maat: € 202,50 eenmalig/);
  assert.doesNotMatch(body,/Niet geoffreerd/);
  assert.match(body,/Totaal per maand: € 30,00/);
  assert.match(body,/Totaal per jaar: € 120,00/);
  assert.match(body,/Totaal eenmalig: € 352,50/);
 }
});
