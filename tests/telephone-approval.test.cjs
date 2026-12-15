const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const ts=require('typescript');const {PGlite}=require('@electric-sql/pglite');
function compile(code,deps){const mod={exports:{}};new Function('module','exports','require',ts.transpileModule(code,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(mod,mod.exports,name=>deps[name]);return mod.exports;}
test('telephone approval requires a reason except for Erik and explicit confirmation',async()=>{
 let actor={ok:false};let calls=0;
 const {POST}=compile(fs.readFileSync('app/api/deals/[dealId]/telephone-approval/route.ts','utf8'),{'next/server':{NextResponse:{json:(body,options)=>({body,...options})}},'@/lib/local-auth':{requireLocalUser:async()=>actor},'@/lib/protected-admin':{isProtectedAdminEmail:email=>email==='owner@test.nl'},'@/lib/deal-approval-server':{recordTelephoneDealApproval:async()=>{calls++;return {accepted_at:'now'}}}});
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
 new Function('exports','withTransaction','canManageDeal','createId','quoteSnapshotFromDeal','snapshotHashFromDeal','queueLicenseIncrease','syncLicenseIncreases','isProtectedAdminEmail','deliverPendingApprovalNotifications',code)(mod.exports,fn=>db.transaction(fn),()=>true,()=> 'approval',()=>({total:100}),()=> 'snapshot',license.queueLicenseIncrease,async()=>{},email=>email==='owner@test.nl',async()=>{});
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
 const bypass=await mod.exports.recordTelephoneDealApproval('deal',actor,'Spoedlevering','without_approval');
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
 const existing=(await db.query('select * from deal_approvals')).rows;assert.equal(existing.length,1);assert.equal(existing[0].status,'accepted');assert.equal(existing[0].snapshot_hash,'snapshot');
 }finally{await db.close();}
});

test('manual approval submits the selected action and trimmed reason',async()=>{
 const source=fs.readFileSync('components/deal-editor.tsx','utf8');
 const start=source.indexOf('  async function handleTelephoneApproval(');
 const end=source.indexOf('  async function handleManualCustomerApproval(',start);
 const code=ts.transpileModule(source.slice(start,end),{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
 for(const action of ['telephone','without_approval']) {
  let confirmations=0;let submitted;let error;
  const noop=()=>{};
  const handler=new Function('canEditDeal','manualApprovalBusy','acceptedAt','window','isProtectedAdminEmail','user','customerName','dealId','fetch','setStatus','setManualApprovalBusy','setAcceptedAt','setAcceptedByName','setAcceptedByEmail','setApprovalStatus','refreshDealAssets','setManualApprovalError','setManualApprovalOpen',code+';return handleTelephoneApproval;')(
   true,false,null,{confirm:()=>{confirmations++;return true;}},()=>true,{email:'owner@test.nl'},'Klant','deal',async(url,options)=>{submitted=JSON.parse(options.body);return {ok:true,json:async()=>({deal:{accepted_at:'now'}})};},noop,noop,noop,noop,noop,noop,noop,message=>{error=message;},noop);
  await handler(action,'   ');
  assert.match(error,/Vul een reden in/);assert.equal(submitted,undefined);
  await handler(action,' Mijn reden ');
  assert.equal(confirmations,action==='telephone'?1:0);assert.equal(submitted.reason,'Mijn reden');assert.equal(submitted.action,action);
 }
});
