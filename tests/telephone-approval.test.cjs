const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const ts=require('typescript');const {PGlite}=require('@electric-sql/pglite');
function compile(code,deps){const mod={exports:{}};new Function('module','exports','require',ts.transpileModule(code,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(mod,mod.exports,name=>deps[name]);return mod.exports;}
test('telephone approval requires a reason except for Erik and explicit confirmation',async()=>{
 let actor={ok:false};let calls=0;
 const {POST}=compile(fs.readFileSync('app/api/deals/[dealId]/telephone-approval/route.ts','utf8'),{'@/lib/approved-deal-fulfillment':{},'next/server':{after:()=>{},NextResponse:{json:(body,options)=>({body,...options})}},'@/lib/local-auth':{requireLocalUser:async()=>actor},'@/lib/protected-admin':{isProtectedAdminEmail:email=>email==='owner@test.nl'},'@/lib/deal-approval-server':{recordTelephoneDealApproval:async()=>{calls++;return {accepted_at:'now'}}}});
 const run=body=>POST(new Request('https://example.test',{method:'POST',body:JSON.stringify(body)}),{params:Promise.resolve({dealId:'deal'})});
 assert.equal((await run({confirmed:true})).status,401);actor={ok:true,user:{email:'other@test.nl'}};
 assert.equal((await run({confirmed:true})).status,400);
 assert.equal((await run({confirmed:true,reason:'   '})).status,400);
 assert.equal((await run({confirmed:true,reason:'x'.repeat(4001)})).status,400);
 assert.equal((await run({confirmed:true,reason:'Klant bevestigt later schriftelijk'})).status,200); calls=0; actor.user.email='owner@test.nl';
 assert.equal((await run({confirmed:false})).status,400);assert.equal(calls,0);
 assert.equal((await run({confirmed:true})).status,200);assert.equal(calls,1);
 assert.equal((await run({confirmed:true,action:'invalid',reason:'Test'})).status,400);
 assert.equal((await run({confirmed:true,action:'without_approval'})).status,400);
 assert.equal((await run({confirmed:true,action:'without_approval',reason:'Spoed'})).status,200);
 assert.equal((await run({confirmed:true,action:'manual'})).status,400);
 assert.equal((await run({confirmed:true,action:'manual',reason:'   '})).status,400);
 assert.equal((await run({confirmed:true,action:'manual',reason:'x'.repeat(4001)})).status,400);
 assert.equal((await run({confirmed:true,action:'manual',reason:'Klantenmail ontvangen'})).status,200);
});
test('telephone approval records matching deal and approval, preserves recorder audit and is idempotent',async()=>{
 const db=new PGlite();try{
 await db.exec(`create table deals(id text primary key, user_id text, contact_name text,contact_email text,calculator_inputs jsonb,accepted_at timestamptz,accepted_by_name text,accepted_by_email text);
 create table deal_approvals(id text primary key,deal_id text unique,created_by text,status text,recipient_email text,contact_name text,quote_snapshot jsonb,snapshot_hash text,accepted_at timestamptz,accepted_by_name text,accepted_by_email text,accepted_ip text,accepted_user_agent text,updated_at timestamptz,token_version integer default 1);
 create table app_settings(key text primary key,payload jsonb);
 create table audit_log(actor_id text,actor_name text,actor_email text,action text,entity_type text,entity_id text,entity_label text,changed_fields text[],changes jsonb);
 insert into deals(id,user_id,contact_name) values('deal','user','Contact');`);
 await db.query('update deals set calculator_inputs=$1::jsonb', [JSON.stringify({assetsExpansion:{relationId:22,lines:[{group:'Gebruikers',label:'Smart Trade Basic Extra gebruiker',quantity:2,cadence:'monthly'}]}})]);
 const license=compile(fs.readFileSync('lib/admin-tool-licenses.ts','utf8'),{'@/lib/local-db':{},'@/lib/deal-relation':{getDealRelationId:()=>22},'@/lib/smart-trade-api':{}});
 const source=fs.readFileSync('lib/deal-approval-server.ts','utf8');const fragment=source.slice(source.indexOf('export async function recordTelephoneDealApproval'));
 const code=ts.transpileModule(fragment,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const mod={exports:{}};
 const planningCalls=[];
 const deliveredKeys=[];
 new Function('exports','withTransaction','canManageDeal','createId','quoteSnapshotFromDeal','snapshotHashFromDeal','queueLicenseIncrease','syncLicenseIncreases','isProtectedAdminEmail','deliverPendingApprovalNotifications','queueDealFulfillment','queueDealPlanningNotification',code)(mod.exports,fn=>db.transaction(fn),()=>true,()=> 'approval',()=>({total:100}),()=> 'snapshot',license.queueLicenseIncrease,async()=>{},email=>email==='owner@test.nl',async(key)=>{deliveredKeys.push(key);},compile(fs.readFileSync('lib/deal-fulfillment-queue.ts','utf8'),{'@/lib/local-db':{}}).queueDealFulfillment,async(_client,_deal,approval,method)=>{planningCalls.push(method);return `planning:${approval.token_version}`;});
 const actor={user:{id:'user',email:'owner@test.nl'},profile:{full_name:'Owner'}};
 const first=await mod.exports.recordTelephoneDealApproval('deal',actor);
 assert.equal((await db.query("select * from app_settings where key like 'deal-approval-notification:telephone:%'")).rows.length,0);
 assert.ok(first.accepted_at);assert.match(first.accepted_by_name,/Telefonisch akkoord/);
 const approval=(await db.query('select * from deal_approvals')).rows[0];assert.equal(approval.status,'accepted');assert.equal(approval.snapshot_hash,'snapshot');
 const second=await mod.exports.recordTelephoneDealApproval('deal',{...actor,profile:{full_name:'Different'}});
 assert.equal(second.accepted_by_name,first.accepted_by_name);
 assert.equal((await db.query("select payload from app_settings where key='admin-tool-license:deal'")).rows[0].payload.quantity,2);
 const audit=(await db.query("select * from app_settings where key like 'deal-telephone-approval:%'")).rows;assert.equal(audit.length,1);assert.equal(audit[0].payload.method,'telephone');assert.equal(audit[0].payload.recordedBy,'user');
 await db.exec("update deals set accepted_at=null where id='deal'; update deal_approvals set status='open',snapshot_hash='old',token_version=token_version+1 where deal_id='deal'");
 await assert.rejects(()=>mod.exports.recordTelephoneDealApproval('deal',{...actor,user:{id:'user',email:'consultant@test.nl'}}),/reden/);
 await mod.exports.recordTelephoneDealApproval('deal',{...actor,user:{id:'user',email:'consultant@test.nl'}},'Klant bevestigt morgen');
 const notification=(await db.query("select payload from app_settings where key like 'deal-approval-notification:telephone:%' and payload->>'email'='consultant@test.nl'")).rows;
 assert.equal(notification.length,1); assert.equal(notification[0].payload.reason,'Klant bevestigt morgen');
 const event=(await db.query("select * from audit_log where actor_email='consultant@test.nl'")).rows[0];
 assert.equal(event.changes.telephone_approval_reason.after,'Klant bevestigt morgen');
 assert.equal(notification[0].payload.buttonLabel,'Handmatig akkoord vastleggen');
 assert.equal(event.changes.approval_method.after,'Telefonisch akkoord ontvangen');
 await db.exec("update deals set accepted_at=null where id='deal'; update deal_approvals set token_version=token_version+1 where deal_id='deal'");
 await assert.rejects(()=>mod.exports.recordTelephoneDealApproval('deal',actor,'','without_approval'),/reden/);
 const queuedBeforeBypass=(await db.query("select count(*) from app_settings where key like 'deal-fulfillment:%'")).rows[0].count;
 const bypass=await mod.exports.recordTelephoneDealApproval('deal',actor,'Spoedlevering','without_approval');
 assert.equal((await db.query("select count(*) from app_settings where key like 'deal-fulfillment:%'")).rows[0].count,queuedBeforeBypass);
 assert.match(bypass.accepted_by_name,/Zonder akkoord doorgezet/);
 assert.equal((await db.query("select payload from app_settings where payload->>'method'='without_approval' and key like 'deal-approval-notification:%'")).rows.length,0);
 await db.exec("update deals set accepted_at=null where id='deal'; update deal_approvals set token_version=token_version+1 where deal_id='deal'");
 await mod.exports.recordTelephoneDealApproval('deal',{...actor,user:{id:'user',email:'consultant@test.nl'}},'Spoedlevering','without_approval');
 const bypassMail=(await db.query("select payload from app_settings where payload->>'method'='without_approval' and key like 'deal-approval-notification:%'")).rows[0].payload;
 assert.equal(bypassMail.quoteDetails.calculatorInputs.assetsExpansion.lines[0].label,'Smart Trade Basic Extra gebruiker');
 await db.exec("update deals set calculator_inputs='{}'::jsonb where id='deal'");
 assert.equal((await db.query("select payload from app_settings where payload->>'method'='without_approval' and key like 'deal-approval-notification:%'")).rows[0].payload.quoteDetails.calculatorInputs.assetsExpansion.lines[0].quantity,2);
 assert.equal(bypassMail.buttonLabel,'Handmatig akkoord vastleggen');assert.equal(bypassMail.reason,'Spoedlevering');
 const bypassEvent=(await db.query("select * from audit_log where changes->'approval_method'->>'after'='Zonder akkoord doorzetten' and actor_email='consultant@test.nl'")).rows[0];
 assert.equal(bypassEvent.changes.approval_button.after,'Handmatig akkoord vastleggen');
 await db.exec("update deals set accepted_at=null where id='deal'; update deal_approvals set token_version=token_version+1 where deal_id='deal'");
 const consultant={...actor,user:{id:'user',email:'consultant@test.nl'}};
 await assert.rejects(()=>mod.exports.recordTelephoneDealApproval('deal',actor,'','manual'),/reden/);
 const manual=await mod.exports.recordTelephoneDealApproval('deal',consultant,'Klantenmail ontvangen','manual');
 assert.equal((await db.query("select payload from app_settings where key like 'deal-fulfillment:%' and payload->>'acceptedAt'=$1",[manual.accepted_at.toISOString()])).rows[0].payload.actorId,'user');
 assert.equal(manual.accepted_by_name,'Handmatig akkoord vastgelegd door Owner');
 const manualMail=(await db.query("select payload from app_settings where payload->>'method'='manual' and key like 'deal-approval-notification:%'")).rows[0].payload;
 assert.equal(manualMail.reason,'Klantenmail ontvangen');
 const manualAudit=(await db.query("select changes from audit_log where action='manual_approval'")).rows[0].changes;
 assert.equal(manualAudit.telephone_approval_reason.after,'Klantenmail ontvangen');
 const existing=(await db.query('select * from deal_approvals')).rows;assert.equal(existing.length,1);assert.equal(existing[0].status,'accepted');assert.equal(existing[0].snapshot_hash,'snapshot');
 assert.deepEqual(planningCalls,['telephone','telephone','without_approval','without_approval','manual']);
 assert.deepEqual(deliveredKeys.filter(key=>key.startsWith('planning:')),['planning:1','planning:2','planning:3','planning:4','planning:5']);
 }finally{await db.close();}
});

test('manual approval submits a trimmed reason without an action choice',async()=>{
 const source=fs.readFileSync('components/deal-editor.tsx','utf8');
 const start=source.indexOf('  async function handleManualApproval(');
 const end=source.indexOf('  async function handleManualCustomerApproval(',start);
 const code=ts.transpileModule(source.slice(start,end),{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
 let submitted;let error;
 const noop=()=>{};
 const handler=new Function('canEditDeal','manualApprovalBusy','acceptedAt','dealId','fetch','setStatus','setManualApprovalBusy','setAcceptedAt','setAcceptedByName','setAcceptedByEmail','setApprovalStatus','setPreviousApproval','refreshDealAssets','setManualApprovalError','setManualApprovalOpen',code+';return handleManualApproval;')(
  true,false,null,'deal',async(url,options)=>{submitted=JSON.parse(options.body);return {ok:true,json:async()=>({deal:{accepted_at:'now'}})};},noop,noop,noop,noop,noop,noop,noop,noop,message=>{error=message;},noop);
 await handler('   ');
 assert.match(error,/Vul een reden in/);assert.equal(submitted,undefined);
 await handler(' Mijn reden ');
 assert.deepEqual(submitted,{confirmed:true,reason:'Mijn reden',action:'manual'});
 assert.doesNotMatch(source.match(/<form\s+id="deal-manual-approval-form"[\s\S]+?<\/form>/)[0],/<select/);
});

test('starting implementation retains the saved approved offer', async () => {
 const source = fs.readFileSync('components/deal-editor.tsx', 'utf8');
 const handler = source.slice(source.indexOf('  async function handleStartImplementation('), source.indexOf('  async function completeImplementationProgress('));
 const code = ts.transpileModule(handler, {compilerOptions: {target: ts.ScriptTarget.ES2022}}).outputText;
 const deal = {accepted_at: '2026-12-15T10:38:12Z', customer_name: 'Klant', package_name: 'Basic', implementation_total: 5145};
 const implementation = {id: 'implementation'};
 let saved = 0;
 let inserted;
 const bindings = {
  user: {id: 'actor'}, implementationBusy: false, isAssetsExpansionDeal: false, implementation: null,
  supabase: {from: () => ({insert: payload => {
   inserted = payload;
   return {select: () => ({single: async () => ({data: implementation})})};
  }})},
  dealId: 'deal', customerName: 'Gewijzigde klant', quoteTitle: 'Werkversie',
  contactName: '', activeResult: {name: 'Premium'}, implementationTotal: 6000, salesName: '', currentSalesName: '', archivedAt: null,
  getDealWithFallback: async () => ({deal}), window: {confirm: () => true},
  handleSave: async () => { saved += 1; return true; },
  updateDealWithFallback: async () => ({deal: {archived_at: '2026-12-15T10:42:00Z'}}),
  setImplementationBusy: () => {}, setStatus: () => {}, setImplementation: () => {}, setArchivedAt: () => {}, refreshDealAssets: async () => {},
 };
 const run = new Function(...Object.keys(bindings), `${code}; return handleStartImplementation;`)(...Object.values(bindings));
 await run();
 assert.equal(saved, 0);
 assert.equal(inserted.customer_name, 'Klant');
 assert.equal(inserted.package_name, 'Basic');
 assert.equal(inserted.implementation_total, 5145);
 deal.accepted_at = null;
 await run();
 assert.equal(saved, 1);
 assert.equal(inserted.customer_name, 'Gewijzigde klant');
 assert.equal(inserted.implementation_total, 6000);
});
