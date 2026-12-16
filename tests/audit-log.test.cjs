const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const ts=require('typescript');
const {PGlite}=require('@electric-sql/pglite');
function loader(overrides={}) {
 const cache=new Map();
 function load(file) {
  file=path.resolve(file); if(cache.has(file))return cache.get(file).exports;
  const mod={exports:{}};cache.set(file,mod);
  new Function('module','exports','require',ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText)(mod,mod.exports,name=>{
   if(name in overrides)return overrides[name];
   if(name.startsWith('.'))return load(path.resolve(path.dirname(file),name+'.ts'));
   if(name.startsWith('@/'))return load(name.slice(2)+'.ts');
   return require(name);
  });return mod.exports;
 }return load;
}
const load=loader();
const {AUDIT_LOG_SCHEMA,AUDIT_TABLES}=load('lib/audit-schema.ts');
const {buildAuditLogQuery}=load('lib/audit-log-query.ts');
const user='11111111-1111-4111-8111-111111111111';
const other='22222222-2222-4222-8222-222222222222';
async function setup() {
 const db=new PGlite();
 const source=ts.createSourceFile('db.ts',fs.readFileSync('lib/local-db.ts','utf8'),ts.ScriptTarget.Latest);let schema;
 function visit(node){if(ts.isNoSubstitutionTemplateLiteral(node)&&node.text.includes('create table if not exists public.profiles'))schema=node.text;ts.forEachChild(node,visit);}visit(source);
 await db.exec(schema.replace('create extension if not exists pgcrypto;',''));
 await db.query('insert into profiles(id,full_name,email) values ($1,$2,$3),($4,$5,$6)',[user,'User One','one@example.test',other,'User Two','two@example.test']);
 await db.exec(AUDIT_LOG_SCHEMA);return db;
}
test('database audit records actual changes atomically, safely and without backfilling history',async()=>{
 const db=await setup();
 try {
  assert.equal((await db.query('select * from audit_log')).rows.length,0);
  assert.equal((await db.query("select * from pg_trigger where tgname='audit_changes'")).rows.length,AUDIT_TABLES.length);
  const deal=(await db.query('insert into deals(user_id,customer_name,monthly_total,notes) values ($1,$2,100,$3) returning id',[user,'Example Customer','PRIVATE NOTES'])).rows[0];
  await db.transaction(async tx=>{
   await tx.query("select set_config('sales.audit_actor',$1,true)",[JSON.stringify({id:user,name:'User One',email:'one@example.test'})]);
   await tx.query('update deals set monthly_total=150,notes=$2,updated_at=now() where id=$1',[deal.id,'NEW PRIVATE NOTES']);
  });
  let entries=(await db.query('select * from audit_log order by id')).rows;
  assert.equal(entries.length,2);assert.equal(entries[1].actor_id,user);assert.deepEqual(entries[1].changes.monthly_total,{before:100,after:150});assert.ok(entries[1].changed_fields.includes('notes'));assert.ok(!JSON.stringify(entries).includes('PRIVATE NOTES'));
  await db.query('update deals set monthly_total=150,updated_at=now() where id=$1',[deal.id]);
  assert.equal((await db.query('select * from audit_log')).rows.length,2);
  await assert.rejects(db.transaction(async tx=>{await tx.query('update deals set monthly_total=200 where id=$1',[deal.id]);throw Error('rollback');}),/rollback/);
  assert.equal((await db.query('select * from audit_log')).rows.length,2);
  await db.query('insert into app_settings(key,payload) values ($1,$2)',['service-settings',JSON.stringify({apiToken:'TOP_SECRET_TOKEN'})]);
  await db.query('update profiles set password_hash=$2,two_factor_secret=$3,role=$4 where id=$1',[user,'TOP_SECRET_HASH','TOP_SECRET_2FA','manager']);
  await db.query('delete from deals where id=$1',[deal.id]);
  entries=(await db.query('select * from audit_log order by id')).rows;
  assert.ok(!JSON.stringify(entries).includes('TOP_SECRET'));assert.equal(entries.at(-1).action,'delete');assert.equal(entries.at(-1).entity_label,'Example Customer');assert.equal(entries.at(-1).actor_name,'Systeem');
  await db.exec(AUDIT_LOG_SCHEMA);assert.equal((await db.query("select * from pg_trigger where tgname='audit_changes'")).rows.length,AUDIT_TABLES.length);
 } finally {await db.close();}
});
test('session attribution is validated, transaction-local and never exposes session tokens',async()=>{
 const db=await setup();let headers=new Headers();
 const context=loader({'next/headers':{headers:async()=>headers}})('lib/audit-context.ts');
 try {
  const token='TOP_SECRET_SESSION';const hash=require('node:crypto').createHash('sha256').update(token).digest('hex');
  await db.query("insert into app_sessions(token_hash,user_id,expires_at) values ($1,$2,now()+interval '1 day')",[hash,user]);
  let rows=(await db.query('select * from audit_log')).rows;assert.equal(rows.length,1);assert.equal(rows[0].action,'login');assert.equal(rows[0].actor_id,user);assert.equal(rows[0].entity_id,user);assert.ok(!JSON.stringify(rows).includes(hash));
  headers=new Headers({cookie:`st_session=${token}`});
  await db.transaction(async tx=>{await context.setAuditActor(tx);await tx.query('update profiles set job_title=$2 where id=$1',[other,'Consultant']);});
  rows=(await db.query('select * from audit_log order by id')).rows;assert.equal(rows.at(-1).actor_id,user);assert.equal(rows.at(-1).entity_id,other);
  headers=new Headers({authorization:'Bearer expired-or-forged',cookie:`st_session=${token}`});
  await db.transaction(async tx=>{await context.setAuditActor(tx);await tx.query('update profiles set job_title=$2 where id=$1',[other,'Manager']);});
  rows=(await db.query('select * from audit_log order by id')).rows;assert.equal(rows.at(-1).actor_id,null);assert.equal(rows.at(-1).actor_name,'Onbekende sessie');
  await db.query('update app_sessions set last_seen_at=now() where token_hash=$1',[hash]);assert.equal((await db.query('select * from audit_log')).rows.length,3);
  assert.equal(context.isAuditedMutation('update public.app_sessions set last_seen_at=now()'),false);
  assert.equal(context.isAuditedMutation('with changed as (update public.deals set notes=$1 returning *) select * from changed'),true);
  assert.equal(context.isAuditedMutation('select * from deals'),false);
  await db.query('delete from app_sessions where token_hash=$1',[hash]);assert.equal((await db.query('select * from audit_log order by id desc limit 1')).rows[0].action,'session_end');
 } finally {await db.close();}
});
test('log filters are parameterized, cursor-paginated and use Dutch calendar dates',async()=>{
 const db=await setup();
 try {
  await db.query("insert into audit_log(created_at,actor_name,action,entity_type,entity_id,entity_label) values ('2026-12-09 23:30:00+00','User','update','deals','1','100% Customer'),('2026-12-10 23:30:00+00','User','update','deals','2','Other')");
  const filtered=buildAuditLogQuery(new URLSearchParams({from:'2026-12-10',to:'2026-12-10',entity:'deals',action:'update'}));
  const result=await db.query(filtered.sql,filtered.values);assert.equal(result.rows.length,1);assert.equal(result.rows[0].entity_id,'1');
  const search=buildAuditLogQuery(new URLSearchParams({q:'100%'}));assert.equal((await db.query(search.sql,search.values)).rows.length,1);
  for(const params of [{from:'2026-02-31'},{entity:'audit_log;drop table profiles'},{cursor:'1 OR true'},{action:'unknown'}])assert.throws(()=>buildAuditLogQuery(new URLSearchParams(params)),/Ongeldig/);
  const cursor=buildAuditLogQuery(new URLSearchParams({cursor:result.rows[0].id}));assert.equal((await db.query(cursor.sql,cursor.values)).rows.length,0);
 } finally {await db.close();}
});
test('log API enforces configured role access and returns a bounded page with a continuation cursor',async()=>{
 let actor={ok:false};let queries=0;let logPermission="none";
 const api=loader({
  'next/server':{NextResponse:{json:(body,init)=>({body,...init})}},
  '@/lib/local-auth':{requireLocalUser:async()=>actor},
  '@/lib/role-tab-access-storage':{readLocalRoleTabAccess:async()=>({sales:{log:logPermission},admin:{log:'read'}})},
  '@/lib/local-db':{query:async()=>{queries++;return {rows:Array.from({length:51},(_,i)=>({id:String(100-i)}))};}},
 })('app/api/admin/log/route.ts');
 const request=new Request('https://example.test/api/admin/log');
 assert.equal((await api.GET(request)).status,401);
 actor={ok:true,profile:{role:'sales'}};assert.equal((await api.GET(request)).status,403);assert.equal(queries,0);
 actor={ok:true,profile:{role:'admin'}};const response=await api.GET(request);assert.equal(response.status,200);assert.equal(response.body.entries.length,50);assert.equal(response.body.nextCursor,'51');assert.equal(response.headers['Cache-Control'],'private, no-store');
 actor={ok:true,profile:{role:'sales'}};logPermission='read';assert.equal((await api.GET(request)).status,200);
 logPermission='none';assert.equal((await api.GET(request)).status,403);
});

test('unfiltered log pages sort by timestamp and numeric ID without skipping tied entries', async () => {
 const db = await setup();
 try {
  await db.query(`insert into audit_log(id,created_at,actor_name,action,entity_type,entity_id,entity_label)
    select id, case when id = 101 then '2026-12-14'::timestamptz else '2026-12-16'::timestamptz end,
      'User','update','deals',id::text,'Customer'
    from generate_series(49,101) as ids(id)`);
  const first = buildAuditLogQuery(new URLSearchParams());
  const {rows: firstRows} = await db.query(first.sql, first.values);
  assert.equal(firstRows.length, 51);
  assert.deepEqual(firstRows.slice(0, 3).map(row => row.id), ['100', '99', '98']);
  const next = buildAuditLogQuery(new URLSearchParams({cursor: firstRows[49].id}));
  const {rows: nextRows} = await db.query(next.sql, next.values);
  assert.deepEqual(nextRows.map(row => row.id), ['50', '49', '101']);
  assert.equal(new Set([...firstRows.slice(0, 50), ...nextRows].map(row => row.id)).size, 53);
 } finally { await db.close(); }
});

test('the application DB transport commits mutations and their audit records together, and releases failed transactions',async()=>{
 const db=await setup();let releases=0;
 try {
  const token='transport-session';const hash=require('node:crypto').createHash('sha256').update(token).digest('hex');
  await db.query("insert into app_sessions(token_hash,user_id,expires_at) values ($1,$2,now()+interval '1 day')",[hash,user]);
  const transport=loader({
   pg:{types:{setTypeParser(){}},Pool:class {query(sql,args){return db.query(sql,args);}async connect(){return {query:(sql,args)=>db.query(sql,args),release:()=>{releases++;}};}}},
   'next/headers':{headers:async()=>new Headers({cookie:`st_session=${token}`})},
  })('lib/local-db.ts');
  await transport.queryWithoutSchema('update profiles set job_title=$2 where id=$1',[other,'Sales']);
  let entries=(await db.query('select * from audit_log order by id')).rows;assert.equal(entries.at(-1).actor_id,user);assert.equal(entries.at(-1).changes.job_title.after,'Sales');assert.equal(releases,1);
  await assert.rejects(transport.queryWithoutSchema('update profiles set nonexistent_column=$2 where id=$1',[other,'bad']));
  assert.equal(releases,2);assert.equal((await db.query('select * from audit_log')).rows.length,entries.length);
  const deal=(await transport.queryWithoutSchema('insert into deals(user_id,customer_name) values ($1,$2) returning id',[other,'Archived Customer'])).rows[0];
  await transport.queryWithoutSchema('update deals set archived_at=now() where id=$1',[deal.id]);
  const archived=buildAuditLogQuery(new URLSearchParams({entity:'deals',action:'archive'}));
  let actions=(await db.query(archived.sql,archived.values)).rows;
  assert.equal(actions.length,1);assert.equal(actions[0].actor_email,'one@example.test');assert.equal(actions[0].actor_name,'User One');assert.equal(actions[0].entity_label,'Archived Customer');
  assert.equal(actions[0].changes.archived_at.before,null);assert.ok(actions[0].changes.archived_at.after);
  await transport.queryWithoutSchema('update deals set archived_at=archived_at where id=$1',[deal.id]);
  assert.equal((await db.query(archived.sql,archived.values)).rows.length,1);
  await transport.queryWithoutSchema('update deals set quote_title=$2 where id=$1',[deal.id,'Updated while archived']);
  assert.equal((await db.query('select action from audit_log order by id desc limit 1')).rows[0].action,'update');
  await transport.queryWithoutSchema('update deals set archived_at=null where id=$1',[deal.id]);
  assert.equal((await db.query('select action from audit_log order by id desc limit 1')).rows[0].action,'restore');
  await assert.rejects(transport.queryWithoutSchema('update deals set archived_at=now(),nonexistent_column=$2 where id=$1',[deal.id,'bad']));
  assert.equal((await db.query(archived.sql,archived.values)).rows.length,1);
  await transport.queryWithoutSchema('delete from deals where id=$1',[deal.id]);
  assert.equal((await db.query('select * from deals where id=$1',[deal.id])).rows.length,0);
  actions=(await db.query('select * from audit_log where entity_id=$1 order by id',[deal.id])).rows;
  assert.deepEqual(actions.map(row=>row.action),['insert','archive','update','restore','delete']);
  assert.ok(actions.every(row=>row.actor_id===user && row.entity_label==='Archived Customer'));
  await db.query('update profiles set job_title=$2 where id=$1',[other,'Background']);
  entries=(await db.query('select * from audit_log order by id')).rows;assert.equal(entries.at(-1).actor_name,'Systeem');
 } finally {await db.close();}
});

 test('log permissions default to admins and normalize writable access to read-only',()=>{
 const roles=loader({})('lib/role-tabs.ts');
 const defaults=roles.normalizeRoleTabAccess({});
 assert.equal(defaults.admin.log,'read');assert.equal(defaults.sales.log,'none');
 const configured=roles.normalizeRoleTabAccess({sales:{log:'write'},admin:{log:'none'}});
 assert.equal(configured.sales.log,'read');assert.equal(configured.admin.log,'none');
 assert.equal(roles.getAccessibleTabs('sales',configured).some(tab=>tab.key==='log'),true);
 });
