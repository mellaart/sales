const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const ts=require('typescript');
const {PGlite}=require('@electric-sql/pglite');
function load(file,deps={}){const m={exports:{}};new Function('module','exports','require',ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(m,m.exports,n=>{assert.ok(n in deps,n);return deps[n];});return m.exports;}
const plans=load('lib/deal-assets.ts');
const deal={id:'deal',smart_trade_relation_id:1968,accepted_at:'2026-12-01',package_key:'basic',package_name:'Uitbreiding',modules:[{key:'contracten',qty:1}],calculator_inputs:{quoteLayout:'assets-expansion',assetsExpansion:{administrationName:'detuinkamerlisse',lines:[{group:'Pakket',label:'Pakketadvies: Smart Trade Starter naar Basic',quantity:1,cadence:'monthly',note:'upgrade nodig: Contracten'}]}}};
const asset=(id,assetClass,name,extra={})=>({id,assetClass,owner:1968,name:`Smart Trade Starter ${name} (detuinkamerlisse)`,commissionedAt:'2024-10-01',decommissionedAt:null,customFields:{administratie:'detuinkamerlisse'},...extra});
const sources=()=>[asset(2285,22,'licentie'),asset(2286,52,'klantportaal - Facturen betalen'),asset(5046,24,'licentie extra gebruiker'),asset(12746,24,'licentie extra gebruiker (2)'),asset(12747,24,'licentie extra gebruiker (3)'),asset(13128,53,'klantportaal - Offertes inzien en goedkeuren')];
const pure=load('lib/deal-package-switch.ts',{'@/lib/deal-assets':plans,'@/lib/local-db':{},'@/lib/smart-trade-pull-test':{}});
const make=(rows=sources())=>pure.planPackageSwitch(plans.buildDealAssetPlan(deal,'detuinkamerlisse'),rows,1968,'detuinkamerlisse','2027-01-01','administratie');
test('Tuinkamer: six replacements and Contracts, matching dates and no terminated support',()=>{
 const value=make([...sources(),asset(5047,25,'supportcontract extra gebruiker',{decommissionedAt:'2026-01-31'}),asset(20,22,'licentie',{customFields:{administratie:'other'}}),asset(21,22,'licentie',{owner:999}),asset(22,211,'Domeinnaam',{name:'Domeinnaam detuinkameronline.nl',customFields:{}})]);
 assert.equal(value.endDate,'2026-12-31');assert.equal(value.sources.length,6);
 assert.deepEqual(value.plan.items.map(i=>i.assetClassId),[26,56,28,28,28,57,150]);
 assert.equal(new Set(value.plan.items.map(i=>i.key)).size,7);
 assert.ok(value.plan.items.every(i=>i.name.startsWith('Smart Trade Basic')));
});
test('Schooten: Premium Twinfield is carried into Enterprise with the existing license',()=>{
 const plan={packageKey:'enterprise',warnings:[],packageSwitch:{from:'premium',to:'enterprise'},items:[]};
 const rows=[
  {id:2585,assetClass:18,name:'Smart Trade Premium licentie (schooten)'},
  {id:11634,assetClass:394,name:'Smart Trade Premium connect Twinfield (schooten)'},
 ].map(row=>({...row,owner:3,commissionedAt:'2026-04-01',decommissionedAt:null,customFields:{administratie:'schooten'}}));
 const value=pure.planPackageSwitch(plan,rows,3,'schooten','2027-01-01','administratie');
 assert.deepEqual(value.sources.map(row=>row.id),[2585,11634]);
 assert.deepEqual(value.plan.items.map(row=>row.assetClassId),[34,393]);
 assert.equal(value.plan.items[1].name,'Smart Trade Enterprise connect Twinfield (schooten)');
 assert.equal(value.plan.items[1].replacesAssetId,11634);
 assert.equal(value.endDate,'2026-12-31');
 assert.ok(rows.every(row=>row.decommissionedAt===null));
});
test('Twinfield keeps its connector type across all package switches',()=>{
 const classes={lite:397,starter:396,basic:395,premium:394,enterprise:393};
 for(const [from,source] of Object.entries(classes))for(const [to,target] of Object.entries(classes)){
  assert.deepEqual(plans.packageSwitchClass(from,to,source),{assetClassId:target,isLicense:false});
 }
});
test('calendar arithmetic handles month/year/leap boundaries and rejects invalid dates',()=>{
 for(const [date,expected] of [['2027-01-01','2026-12-31'],['2028-03-01','2028-02-29'],['2027-03-01','2027-02-28']])assert.equal(pure.previousAssetDate(date),expected);
 for(const invalid of ['2027-02-30','garbage','2027-1-1'])assert.throws(()=>pure.previousAssetDate(invalid));
});
test('ambiguous or conflicting sources block before any mutation',()=>{
 assert.throws(()=>make([]),/basislicentie/);
 for(const extra of [{decommissionedAt:'2027-03-01'},{commissionedAt:'2027-01-01'},{parentAsset:5}])assert.throws(()=>make([asset(1,22,'licentie',extra)]));
 assert.throws(()=>make([...sources(),asset(9,9999,'unknown')]),/onbekende pakketklasse/);
});
test('existing module carried once; note fallback supports legacy quotes',()=>{
 assert.equal(make([...sources(),asset(40,136,'module - Contracten')]).plan.items.filter(i=>i.assetClassId===150).length,1);
 const legacy={...deal,modules:[]}; assert.equal(plans.buildDealAssetPlan(legacy).items[0].assetClassId,150);
});

async function harness({failCreate=false,failEnd=false,corruptTarget=false}={}) {
 const db=new PGlite();await db.exec(`create table app_settings(key text primary key,payload jsonb,updated_at timestamptz);
 create table deal_asset_creations(id uuid default gen_random_uuid(),deal_id text,plan_key text,asset_class_id int,asset_name text,smart_trade_asset_id int,status text,created_by text,created_at timestamptz default now(),updated_at timestamptz,unique(deal_id,plan_key));`);
 const remote=new Map(sources().map(a=>[a.id,a]));let next=20000, locked=false, failOnce=failEnd;
 const events=[];
 const query=async(sql,v)=>{if(sql.includes('from public.implementations'))return {rows:[]};if(sql.startsWith('update public.implementations'))return {rows:[]};return db.query(sql,v);};
 const database={query,withTransaction:async(fn)=>{let owns=false;try{return await fn({query:async(sql,v)=>{
  if(sql.includes('pg_try_advisory_xact_lock')) {if(locked)return {rows:[{locked:false}]};locked=true;owns=true;return {rows:[{locked:true}]};}return query(sql,v);
 }});}finally{if(owns)locked=false;}}};
 const trade={getSmartTradePullConfig:()=>({baseUrl:'https://example.test'}),getSmartTradePullHeaders:()=>({}),fetchWithSmartTradeTimeout:async(url,_headers,_env,init={})=>{
  const u=new URL(url),id=Number(u.pathname.split('/').pop());
  if(u.pathname==='/asset_custom_fields')return Response.json({data:[{id:46,systemName:'administratie'}]});
  if(init.method==='POST'){
   events.push('create');const body=JSON.parse(init.body);const a={id:next++,...body,decommissionedAt:null};remote.set(a.id,a);
   if(corruptTarget)a.commissionedAt='2026-12-01';if(failCreate==='http')return Response.json({message:'server error'},{status:500});if(failCreate)throw new Error('timeout after creation');return Response.json({data:a});
  }
  if(init.method==='PUT'){
   events.push(`end:${id}`);Object.assign(remote.get(id),JSON.parse(init.body));
   if(failOnce){failOnce=false;throw new Error('timeout after end date applied');}
   return Response.json({data:remote.get(id)});
  }
  if(u.pathname==='/assets')return Response.json({data:[...remote.values()],meta:{pagination:{total_pages:1}}});
  assert.ok(remote.has(id),url);return Response.json({data:remote.get(id)});
 }};
 const sw=load('lib/deal-package-switch.ts',{'@/lib/deal-assets':plans,'@/lib/local-db':database,'@/lib/smart-trade-pull-test':trade});
 const progress=load('lib/implementation-assets-progress.ts',{'@/lib/deal-assets':plans,'@/lib/local-db':database});
 const deps={'@/lib/deal-package-switch':sw,'@/lib/admin-tool-licenses':{getLicenseSync:async()=>null},'@/lib/implementation-assets-progress':progress,'@/lib/deal-relation':{getDealRelationId:()=>1968},'next/server':{NextResponse:{json:(body,init)=>({body,...init})}},'@/lib/deal-assets':plans,'@/lib/local-auth':{requireLocalUser:async()=>({ok:true,user:{id:'actor'},profile:{role:'admin'}})},'@/lib/local-db':database,'@/lib/local-table':{executeLocalTableQuery:async()=>({data:deal})},'@/lib/role-tab-access-storage':{readLocalRoleTabAccess:async()=>({})},'@/lib/role-tabs':{getTabPermission:()=> 'write'},'@/lib/smart-trade-pull-test':trade};
 const route=load('app/api/deals/[dealId]/assets/route.ts',deps);
 await db.query('insert into app_settings(key,payload) values($1,$2)', ['deal-fulfillment:deal',JSON.stringify({administrationName:'detuinkamerlisse',startDate:'2027-01-01'})]);
 const call=async(method,body)=>route[method](new Request('https://example.test',{method,body:body?JSON.stringify(body):undefined}),{params:Promise.resolve({dealId:'deal'})});
 return {db,remote,events,sw,call};
}
test('real route creates once, verifies all targets before end dates, freezes settings and survives repeat',async()=>{
 const h=await harness();try{
  const preview=await h.call('GET');assert.equal(preview.body.overview.total,7);assert.equal(h.events.length,0);
  const result=await h.call('POST');assert.equal(result.status,200,JSON.stringify(result.body));assert.equal(result.body.overview.packageSwitch.completed,true);
  assert.deepEqual(h.events.slice(0,7),Array(7).fill('create'));assert.equal(h.events.filter(e=>e.startsWith('end:')).length,6);
  for(const a of h.remote.values())assert.equal(a.id<20000?a.decommissionedAt:a.commissionedAt,a.id<20000?'2026-12-31':'2027-01-01');
  assert.equal((await h.call('PUT',{administrationName:'other',startDate:'2027-02-01'})).status,409);
  assert.equal((await h.call('POST')).status,200);assert.equal(h.events.length,13);
  await assert.rejects(h.sw.savePackageSwitch('other-deal',make()),/andere pakketwissel/);
 }finally{await h.db.close();}
});
test('ambiguous creation stays pending; retry cannot duplicate or terminate sources',async()=>{
 const h=await harness({failCreate:true});try{
  assert.equal((await h.call('POST')).status,502);assert.equal((await h.call('POST')).status,409);
  assert.deepEqual(h.events,['create']);assert.ok(sources().every(a=>h.remote.get(a.id).decommissionedAt===null));
 }finally{await h.db.close();}
});
test('interrupted termination resumes safely without recreating assets',async()=>{
 const h=await harness({failEnd:true});try{
  assert.equal((await h.call('POST')).status,500);
  const pending=await h.call('GET');assert.equal(pending.body.overview.packageSwitch.completed,false);assert.equal(pending.body.overview.missingCount,0);
  assert.equal((await h.call('POST')).status,200);assert.equal(h.events.filter(e=>e==='create').length,7);
  assert.equal(h.events.filter(e=>e==='end:2285').length,1);
 }finally{await h.db.close();}
});

test('concurrent submissions serialize and cannot duplicate assets',async()=>{
 const h=await harness();try{
  const results=await Promise.all([h.call('POST'),h.call('POST')]);
  assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
  assert.equal(h.events.filter(e=>e==='create').length,7);
 }finally{await h.db.close();}
});
test('HTTP server errors also retain the pending creation claim',async()=>{
 const h=await harness({failCreate:'http'});try{
  assert.equal((await h.call('POST')).status,502);assert.equal((await h.call('POST')).status,409);
  assert.deepEqual(h.events,['create']);
 }finally{await h.db.close();}
});
test('wrong start date returned by Smart Trade blocks all source terminations',async()=>{
 const h=await harness({corruptTarget:true});try{
  assert.equal((await h.call('POST')).status,500);
  assert.equal(h.events.filter(e=>e.startsWith('end:')).length,0);
 }finally{await h.db.close();}
});
