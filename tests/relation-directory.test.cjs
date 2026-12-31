const assert = require("node:assert/strict");
const { test } = require("node:test");
const { readFileSync } = require("node:fs");
const ts = require("typescript");
function load(file, deps = {}) {
  const code = ts.transpileModule(readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  const exports = {};
  new Function("exports", "require", code)(exports, name => deps[name] ?? {});
  return exports;
}
const roles = load("lib/role-tabs.ts");
const api = load("lib/smart-trade-api.ts");
const directory = fetch => load("lib/relation-directory.ts", {
  "node:crypto": require("node:crypto"),
  "@/lib/smart-trade-api": api,
  "@/lib/smart-trade-pull-test": {
    getSmartTradePullConfig: () => ({baseUrl:"https://example.invalid"}),
    getSmartTradePullHeaders: () => ({}),
    fetchWithSmartTradeTimeout: async url => Response.json(await fetch(new URL(url))),
  }
});
test("only sales and admin default to read, even for legacy settings; explicit decisions win", () => {
  for (const input of [{},{sales:[],admin:{deals:"read"}}]) {
    const access = roles.normalizeRoleTabAccess(input);
    for (const role of roles.USER_ROLES) {
      assert.equal(access[role].relations, ["sales","admin"].includes(role) ? "read" : "none");
    }
  }
  const access = roles.normalizeRoleTabAccess({sales:{relations:"none"},admin:{relations:false},support:{relations:"write"}});
  assert.equal(access.sales.relations,"none");
  assert.equal(access.admin.relations,"none");
  assert.equal(access.support.relations,"read");
  assert.ok(!roles.getAccessibleTabs("admin").some(tab => tab.key === "relations"));
});
test("session, password and role checked before accessing the directory", async () => {
  let profile = null, calls = 0;
  const {POST} = load("app/api/local/relations/route.ts",{
    "@/lib/local-auth": {getLocalSessionFromRequest:async()=>profile && ({user:{user_metadata:profile}})},
    "@/lib/role-tabs":roles,
    "@/lib/role-tab-access-storage":{readLocalRoleTabAccess:async()=>roles.normalizeRoleTabAccess({admin:{relations:"none"}})},
    "@/lib/relation-directory":{currentDirectory:()=>{calls++;return null;}}
  });
  const run = () => POST(new Request("https://test.invalid?scope=all",{method:"POST",headers:{"content-type":"application/json"},body:'{"cursor":""}'}));
  assert.equal((await run()).status,401);
  for (profile of [{role:"support"},{role:"admin"},{role:"sales",must_set_password:true},{role:"wrong"}]) {
    assert.equal((await run()).status,403);
  }
  assert.equal(calls,0);
  profile = {role:"sales"};
  assert.equal((await run()).status,202);
  assert.equal(calls,1);
});
const customer = id => ({id,company:"Demo "+id,customFields:[{typeId:"6",value:"1"}],contactPersons:{data:[]},addresses:{data:[]}});
async function snapshot(d) {
  assert.equal(d.currentDirectory(),null);
  await new Promise(resolve=>setImmediate(resolve));
  return d.currentDirectory();
}
test("sync filters mobile customers across pages and handles contacts, loss of eligibility and restarts", async t => {
  let now=1000000,rev=1;
  t.mock.method(Date,"now",()=>now);
  const d=directory(url=>{
    assert.equal(url.pathname,"/relations");
    const page=Number(url.searchParams.get("page"));
    if(page===1) return {data:[
      {id:7,company:"Pin",customFields:[{typeId:7,value:true}]},
      {...customer(8),customFields:[{typeId:6,value:false}]},
      {...customer(9),contactPersons:{data:[{id:10,data:{firstName:"Sam",lastname:"Demo",phone:String(rev),iban:"private"}},{id:11,deletedAt:"yesterday"}]}},
    ]};
    if(page===2) return {data:[customer(20),rev===1?customer(21):{...customer(21),customFields:[]},...(rev>1?[customer(22)]:[])]};
    return {data:[]};
  });
  const a=await snapshot(d);
  assert.equal(d.currentDirectory(),a);
  const all=d.changes(a,"");
  assert.deepEqual(all.updated.map(r=>r.id),["9","20","21"]);
  assert.equal(all.updated[0].contacts.length,1);
  assert.equal(all.updated[0].contacts[0].name,"Sam Demo");
  assert.ok(!JSON.stringify(all).includes("private"));
  assert.deepEqual(d.changes(a,a.cursor).updated,[]);
  now+=61000;rev++;
  const b=await snapshot(d), delta=d.changes(b,a.cursor);
  assert.deepEqual(delta.updated.map(r=>r.id),["9","22"]);
  assert.deepEqual(delta.removed,["21"]);
  assert.equal(d.changes(b,"unknown").needVersions,true);
  assert.deepEqual(d.changes(b,"unknown",Object.fromEntries(all.updated.map(r=>[r.id,r.version]))),delta);
});
test("without includes only matching customers trigger paginated contact requests",async()=>{
  const d=directory(url=>{
    const first=url.searchParams.get("page")==="1";
    if(url.pathname==="/relations") return {data:first?[{...customer(3),contactPersons:undefined},{id:4}]:[]};
    assert.equal(url.pathname,"/relations/3/contactpersons");
    return {data:[{id:first?11:12,name:first?"A":"B"}],meta:{pagination:{total_pages:2}}};
  });
  assert.equal((await snapshot(d)).entries[0].contacts.length,2);
});
test("failed pages never produce a partial snapshot",async()=>{
  const d=directory(url=>url.searchParams.get("page")==="1"?{data:[customer(4)]}:{});
  await assert.rejects(snapshot(d),/mislukt/);
});
test("postal and delivery addresses are merged, searchable fields are limited and address-only changes sync",async t=>{
  let now=1000000,rev=1;
  t.mock.method(Date,"now",()=>now);
  const d=directory(url=>{
    assert.equal(url.pathname,"/relations");
    assert.ok(url.searchParams.get("include").includes("addresses"));
    const base={street:"Demoweg",houseNumber:14,numberAddition:"B",postalCode:"1234 AB",city:"Stad",country:"NL",note:"private"};
    const addresses=[
      {street:"Park",number:rev,city:"Dorp",isDelivery:1},
      {data:{...base,isContact:"1"}},
      {...base,postcode:"1234AB",isDelivery:true},
      {street:"private",deletedAt:"yesterday"},
      {street:"",country:"NL"},
    ];
    return {data:[{...customer(8),addresses:{data:rev===3?[]:addresses}},customer(9)],meta:{last_page:1}};
  });
  const a=await snapshot(d);
  const item=a.entries[0];
  assert.equal(item.city,"Stad");
  assert.equal(item.addresses.length,2);
  assert.deepEqual(item.addresses[0],{street:"Demoweg",number:"14B",postcode:"1234 AB",city:"Stad",country:"NL",isContact:true,isDelivery:true});
  assert.equal(item.addresses[1].number,"1");
  assert.ok(!JSON.stringify(item).includes("private"));
  now+=61000;rev++;
  const b=await snapshot(d);
  assert.deepEqual(d.changes(b,a.cursor).updated.map(r=>r.id),["8"]);
  now+=61000;rev++;
  const c=await snapshot(d);
  assert.deepEqual(d.changes(c,b.cursor).updated[0].addresses,[]);
  assert.equal(c.entries[0].city,null);
});
test("unsupported includes and truncated addresses use only eligible customers' address pages",async()=>{
  const d=directory(url=>{
    if(url.pathname==="/relations") {
      if(url.searchParams.get("include").includes("addresses")) throw Error("unsupported");
      return {data:[{...customer(3),addresses:{data:[],meta:{last_page:2}}},{id:4},{...customer(5),addresses:undefined}],last_page:1};
    }
    assert.match(url.pathname,/^\/relations\/(3|5)\/addresses$/);
    const page=Number(url.searchParams.get("page"));
    return {data:[{street:"Straat",number:page}],meta:{pagination:{total_pages:2}}};
  });
  assert.deepEqual((await snapshot(d)).entries.map(r=>r.addresses.length),[2,2]);
});

test("mobile sync includes Smart Trade, Worldline and CCV once, with incremental changes", async t => {
  let now = 1000000, changed = false;
  t.mock.method(Date, "now", () => now);
  const row = (id, ...types) => ({...customer(id), customFields: types.map(typeId => ({typeId, value:"ja"}))});
  const d = directory(url => ({ data: url.searchParams.get("page") !== "1" ? [] : [
    row(1,6), row(2,"25"), row(3,26), row(4,6,25,26), row(5,25,26),
    row(6,7), {...row(7,25),deleted:true},
    {...customer(8),customFields:[{typeId:25,value:"0"},{typeId:26,value:false}]},
    changed ? row(9,26) : row(9), changed ? row(10) : row(10,25),
    changed ? row(11,26) : row(11,6,26),
  ] }));
  const first = await snapshot(d);
  assert.deepEqual(d.changes(first,"").updated.map(r=>r.id),["1","2","3","4","5","10","11"]);
  assert.equal(api.isSoftwareRelation(row(2,25,26)),false);
  changed=true;
  now+=61000;
  const delta=d.changes(await snapshot(d), first.cursor);
  assert.deepEqual(delta.updated.map(r=>r.id),["9"]);
  assert.deepEqual(delta.removed,["10"]);
});

test("only manager and admin can explicitly select write for app relations", () => {
  for (const role of roles.USER_ROLES) {
    const eligible = role === "manager" || role === "admin";
    assert.equal(roles.allowsWriteOption(role, "relations"), eligible);
    for (const permission of ["none", "read", "write", true]) {
      const map = roles.normalizeRoleTabAccess({[role]: {relations:permission,assetDirectory:"write",log:"write"}});
      const write = eligible && permission === "write";
      assert.equal(map[role].relations, write ? "write" : permission === "none" ? "none" : "read");
      assert.equal(roles.canWriteTab(role, "relations", map), write);
      assert.equal(roles.canWriteTab(role, "assetDirectory", map), false);
      assert.equal(roles.canWriteTab(role, "log", map), false);
    }
  }
});

test("mobile edits verify access on every request and only change whitelisted fields on the right customer",async()=>{
  let role="manager",permission="write";
  const relation={id:42,company:"Demo",phone:"123",customFields:{data:[{typeId:25,value:1}]}};
  const person={id:12,firstName:"Test",lastName:"Naam",email:"test@example.org",private:"secret"};
  const writes=[];
  const dir=directory(url=>{
    if(url.pathname==="/relations/42")return {data:relation};
    if(url.pathname==="/relations/42/contactpersons")return {data:[person,{id:20,deletedAt:"2026-01-01"}]};
    throw Error("unexpected request");
  });
  const edit=load("lib/mobile-relation-edit.ts",{
    "node:crypto":require("node:crypto"),"@/lib/relation-directory":dir,
    "@/lib/smart-trade-relations":{updateLiveResource:async(path,patch)=>{
      writes.push([path,patch]);Object.assign(path==="relations/42"?relation:person,patch);
    }}
  });
  const {POST}=load("app/api/local/relations/route.ts",{
    "@/lib/local-auth":{getLocalSessionFromRequest:async()=>({user:{user_metadata:{role}}})},
    "@/lib/role-tabs":roles,"@/lib/mobile-relation-edit":edit,
    "@/lib/role-tab-access-storage":{readLocalRoleTabAccess:async()=>roles.normalizeRoleTabAccess({[role]:{relations:permission}})}
  });
  const run=async fields=>POST(new Request("https://test.invalid",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({edit:{relationId:"42",...fields}})}));
  const company=(await (await run({})).json()).data;
  assert.equal(company.fields.company,"Demo");
  assert.equal(company.fields.customFields,undefined);
  const save={version:company.version,changes:{company:"Test BV"}};
  permission="read";
  assert.equal((await run(save)).status,403);
  permission="write";role="consultant";
  assert.equal((await run(save)).status,403);
  role="manager";
  assert.equal((await run({...save,changes:{creditLimit:'10'}})).status,400);
  assert.equal((await run({...save,changes:{email:"incorrect"}})).status,400);
  assert.equal((await run({...save,contactId:'../1'})).status,400);
  assert.equal((await run({...save,contactId:'55',changes:{firstName:'A'}})).status,404);
  assert.equal((await run({contactId:'20'})).status,404);
  assert.deepEqual(writes,[]);
  assert.equal((await run(save)).status,200);
  assert.equal((await run(save)).status,409);
  role="admin";
  const contact=(await (await run({contactId:"12"})).json()).data;
  assert.equal(contact.fields.private,undefined);
  assert.equal((await run({contactId:"12",version:contact.version,changes:{position:"Directeur"}})).status,200);
  assert.deepEqual(writes,[["relations/42",{company:"Test BV"}],["relations/42/contactpersons/12",{position:"Directeur"}]]);
  relation.customFields.data=[];
  assert.equal((await run({})).status,404);
});

test("new mobile contact is appended to the selected relation once, without updating shared addresses",async()=>{
  let role="manager",permission="write";
  const people=[];
  const posts=[];
  const dir=directory(url=>{
    if(url.pathname==="/relations/42")return {data:{id:42,company:"Demo",customFields:{data:[{typeId:26,value:1}]}}};
    if(url.pathname==="/relations/42/contactpersons")return {data:people};
    throw Error("unexpected request");
  });
  const edit=load("lib/mobile-relation-edit.ts",{
    "node:crypto":require("node:crypto"),"@/lib/relation-directory":dir,
    "@/lib/smart-trade-relations":{createLiveResource:async(path,fields)=>{
      posts.push(path);
      people.push({...fields,id:posts.length});
    }}
  });
  const {POST}=load("app/api/local/relations/route.ts",{
    "@/lib/local-auth":{getLocalSessionFromRequest:async()=>({user:{user_metadata:{role}}})},
    "@/lib/role-tabs":roles,"@/lib/mobile-relation-edit":edit,
    "@/lib/role-tab-access-storage":{readLocalRoleTabAccess:async()=>roles.normalizeRoleTabAccess({[role]:{relations:permission}})}
  });
  const run=async fields=>POST(new Request("https://test.invalid",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({edit:{relationId:"42",contactId:"new",...fields}})}));
  const blank=(await (await run({})).json()).data;
  assert.equal(blank.fields.firstName,"");
  assert.equal(blank.fields.company,undefined);
  const changes={firstName:"Pim",lastName:"Test",email:"info@example.org",phone:"123"};
  const request={version:blank.version,changes};
  for(const invalid of [{phone:"123"},{email:"bad",lastName:"Test"},{...changes,isPrimary:"true"},{company:"Test"}])
    assert.equal((await run({...request,changes:invalid})).status,400);
  permission="read";
  assert.equal((await run(request)).status,403);
  permission="write";role="consultant";
  assert.equal((await run(request)).status,403);
  role="manager";
  const results=await Promise.all([run(request),run(request)]);
  assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
  assert.equal((await results.find(r=>r.ok).json()).data.contactId,"1");
  assert.equal((await run(request)).status,409);
  role="admin";
  const version=(await (await run({})).json()).data.version;
  assert.equal((await run({version,changes})).status,409);
  assert.equal((await run({version,changes:{...changes,firstName:"An"}})).status,200);
  assert.deepEqual(posts,["relations/42/contactpersons","relations/42/contactpersons"]);
  assert.deepEqual(people.map(p=>p.firstName),["Pim","An"]);
});

test("mobile deletion is versioned, scoped to a current contact, confirmed and write only",async()=>{
  for (const role of ["manager","admin"]) {
    let permission="write", actualRole=role, blocked=true;
    const people=[{id:12,firstName:"Jan"},{id:13,firstName:"Jan"}];
    const dir=directory(url=>url.pathname==="/relations/42"?{data:{id:42,company:"Demo",customFields:{data:[{typeId:26,value:1}]}}}:{data:people});
    const calls=[];
    const api=load("lib/smart-trade-relations.ts",{"@/lib/smart-trade-pull-test":{
      getSmartTradePullConfig:()=>({baseUrl:"https://example.invalid/v3/api"}),getSmartTradePullHeaders:()=>({}),
      fetchWithSmartTradeTimeout:async(url,headers,env,init)=>{
        calls.push([url,init]);if(!blocked)people.shift();return new Response(null,{status:204});
      }
    }});
    const edit=load("lib/mobile-relation-edit.ts",{"node:crypto":require("node:crypto"),"@/lib/relation-directory":dir,"@/lib/smart-trade-relations":api});
    const {POST}=load("app/api/local/relations/route.ts",{
      "@/lib/local-auth":{getLocalSessionFromRequest:async()=>({user:{user_metadata:{role:actualRole}}})},
      "@/lib/role-tabs":roles,"@/lib/mobile-relation-edit":edit,
      "@/lib/role-tab-access-storage":{readLocalRoleTabAccess:async()=>roles.normalizeRoleTabAccess({[actualRole]:{relations:permission}})}
    });
    const run=fields=>POST(new Request("https://test.invalid",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({edit:{relationId:"42",contactId:"12",...fields}})}));
    const request={action:"deleteContact",version:(await (await run({})).json()).data.version};
    permission="read";assert.equal((await run(request)).status,403);
    permission="write";actualRole="sales";assert.equal((await run(request)).status,403);actualRole=role;
    for(const contactId of [null,"new","../12"])assert.equal((await run({...request,contactId})).status,400);
    assert.equal((await run({...request,changes:{phone:"456"}})).status,400);
    assert.equal((await run({...request,contactId:"45"})).status,404);
    assert.equal((await run({...request,contactId:"13"})).status,409);
    people[0].firstName="Piet";assert.equal((await run(request)).status,409);people[0].firstName="Jan";
    assert.equal(calls.length,0);
    assert.equal((await run(request)).status,409);
    blocked=false;
    const pair=await Promise.all([run(request),run(request)]);
    assert.deepEqual(pair.map(r=>r.status).sort(),[200,409]);
    assert.equal((await pair.find(r=>r.ok).json()).data.deleted,true);
    assert.equal((await run(request)).status,404);
    assert.deepEqual(people,[{id:13,firstName:"Jan"}]);
    assert.equal(calls.length,2);
    for(const call of calls)assert.deepEqual(call,["https://example.invalid/v3/api/relations/42/contactpersons/12",{method:"DELETE",redirect:"error"}]);
  }
});

test("address IDs keep matching delivery and postal locations individually editable",async()=>{
  const base={street:"Park",number:"1",postcode:"1234 AB",city:"Dorp",country:"NL"};
  const d=directory(()=>({data:[{...customer(8),addresses:[{...base,id:12,isContact:true},{...base,id:13,isDelivery:true}]}],meta:{last_page:1}}));
  const rows=(await snapshot(d)).entries[0].addresses;
  assert.deepEqual(rows.map(a=>[a.id,a.isContact,a.isDelivery]),[["12",true,false],["13",false,true]]);
});

test("address writes on mobile use only live customer addresses and explicit manager/admin write access",async()=>{
 for(const permitted of ["manager","admin"]){
  let role=permitted,permission="write",ignore=false;
  const rows=[],writes=[];
  const dir=directory(url=>{
    if(url.pathname==="/relations/42")return {data:{id:42,company:"Demo",customFields:{data:[{typeId:6,value:1}]}}};
    if(url.pathname==="/relations/42/addresses")return {data:rows};
    throw Error("wrong collection");
  });
  const api={
    createLiveResource:async(path,payload)=>{writes.push(path);rows.push({id:12,...payload})},
    updateLiveResource:async(path,payload)=>{writes.push([path,payload]);if(!ignore)Object.assign(rows[0],payload)},
    deleteRelationItem:async(...args)=>{writes.push(args);if(!ignore)rows.shift()}
  };
  const edit=load("lib/mobile-relation-edit.ts",{"node:crypto":require("node:crypto"),"@/lib/relation-directory":dir,"@/lib/smart-trade-relations":api});
  const {POST}=load("app/api/local/relations/route.ts",{
    "@/lib/local-auth":{getLocalSessionFromRequest:async()=>({user:{user_metadata:{role}}})},
    "@/lib/role-tabs":roles,"@/lib/mobile-relation-edit":edit,
    "@/lib/role-tab-access-storage":{readLocalRoleTabAccess:async()=>roles.normalizeRoleTabAccess({[role]:{relations:permission}})}
  });
  const run=fields=>POST(new Request("https://test.invalid",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({edit:{relationId:"42",addressId:"new",...fields}})}));
  const blank=(await (await run({})).json()).data;
  assert.equal(blank.fields.country,"NL");
  const create={version:blank.version,changes:{addressName:"Kantoor",street:"Park",number:"1 B",postcode:"1234 AB",city:"Stad",isDelivery:"true",country:"nl"}};
  const denied=async req=>{
    permission="read";assert.equal((await run(req)).status,403);
    permission="write";role="consultant";assert.equal((await run(req)).status,403);role=permitted;
  };
  await denied(create);
  for(const key of ["isContact","gln","relationId","country","deletedAt"])assert.equal((await run({...create,changes:{...create.changes,[key]:"invalid"}})).status,400);
  assert.equal((await run({...create,changes:{street:"Test"}})).status,400);
  assert.equal((await run({...create,contactId:"12"})).status,400);
  assert.equal((await run({addressId:"../42"})).status,400);
  assert.equal((await run({action:"deleteAddress",version:blank.version})).status,400);
  assert.deepEqual(writes,[]);
  const pair=await Promise.all([run(create),run(create)]);
  assert.deepEqual(pair.map(r=>r.status).sort(),[200,409]);
  const saved=(await pair.find(r=>r.ok).json()).data;
  assert.equal(saved.addressId,"12");assert.equal(rows[0].isDelivery,true);assert.equal(rows[0].isContact,false);
  assert.equal((await run(create)).status,409);
  assert.deepEqual(writes,["relations/42/addresses"]);
  rows.push({...rows[0],id:13,isDelivery:false,isContact:true});
  const update={addressId:"12",version:saved.version,changes:{number:"2",isDelivery:"false"}};
  await denied(update);
  assert.equal((await run({...update,addressId:"13"})).status,409);
  assert.equal((await run({...update,addressId:"99"})).status,404);
  ignore=true;assert.equal((await run(update)).status,409);ignore=false;
  const changed=(await (await run(update)).json()).data;
  assert.deepEqual(writes.at(-1),["relations/42/addresses/12",{number:"2",isDelivery:false}]);
  const del={addressId:"12",action:"deleteAddress",version:changed.version};
  await denied(del);
  assert.equal((await run({...del,version:saved.version})).status,409);
  assert.equal((await run({...del,changes:{}})).status,400);
  ignore=true;assert.equal((await run(del)).status,409);ignore=false;
  assert.equal((await (await run(del)).json()).data.deleted,true);
  assert.deepEqual(writes.at(-1),["42","addresses","12"]);
  assert.equal((await run(del)).status,404);assert.equal(rows[0].id,13);
 }
});

test("linked quotes require both permissions, a current relation and the mobile deal scope",async()=>{
  let role="consultant",deals="read",relations="read",active=true;
  const calls=[];
  const {POST}=load("app/api/local/relations/route.ts",{
    "@/lib/local-auth":{getLocalSessionFromRequest:async()=>({user:{id:"me",user_metadata:{role}}})},
    "@/lib/role-tabs":roles,
    "@/lib/role-tab-access-storage":{readLocalRoleTabAccess:async()=>roles.normalizeRoleTabAccess({[role]:{deals,relations}})},
    "@/lib/relation-directory":{editableRecord:async id=>active&&id==="42"},
    "@/lib/local-db":{query:async(sql,values)=>{calls.push({sql,values});return {rows:[{id:"old",archived_at:"2026-01-01"}]}}}
  });
  const run=(id="42")=>POST(new Request("https://test.invalid",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({quotesFor:id,role:"consultant",user_id:"other"})}));
  relations="none";assert.equal((await run()).status,403);relations="read";
  deals="none";assert.equal((await run()).status,403);deals="read";
  assert.equal((await run("42 OR true")).status,400);
  active=false;assert.equal((await run()).status,404);active=true;
  assert.equal(calls.length,0);
  assert.deepEqual((await (await run()).json()).data,{relationId:"42",quotes:[{id:"old",archived_at:"2026-01-01"}]});
  assert.deepEqual(calls[0].values,["42",true,"me"]);
  assert.match(calls[0].sql,/smart_trade_relation_id is null\s+and .*assetsExpansion,relationId/);
  assert.doesNotMatch(calls[0].sql,/archived_at is null|limit /i);
  role="sales";await run();assert.deepEqual(calls[1].values,["42",false,"me"]);
});

test("linked quote SQL includes historical expansions but an explicit link wins",async()=>{
  const {PGlite}=require("@electric-sql/pglite");
  const db=new PGlite();
  try{
    await db.exec(`create table deals(id text,user_id uuid,smart_trade_relation_id bigint,calculator_inputs jsonb,
      customer_name text, contact_name text, customer_email text, quote_title text, package_name text,created_at timestamptz,
      archived_at timestamptz,monthly_total numeric,implementation_total numeric,approval_requested_at timestamptz,
      approval_expires_at timestamptz, accepted_at timestamptz,accepted_by_name text,valid_until date)`);
    const me="00000000-0000-0000-0000-000000000001",other="00000000-0000-0000-0000-000000000002";
    for(const [id,user,relation,old] of [["a",me,42,99],["b",me,99,42],["c",me,null,"042"],["d",other,null,42],["e",me,null,"not an id"]]){
      await db.query("insert into deals(id,user_id,smart_trade_relation_id,calculator_inputs,archived_at) values ($1,$2,$3,$4,now())",[id,user,relation,{assetsExpansion:{relationId:old}}]);
    }
    let role="sales";
    const {POST}=load("app/api/local/relations/route.ts",{
      "@/lib/local-auth":{getLocalSessionFromRequest:async()=>({user:{id:me,user_metadata:{role}}})},
      "@/lib/role-tabs":roles,"@/lib/local-db":{query:(sql,args)=>db.query(sql,args)},
      "@/lib/role-tab-access-storage":{readLocalRoleTabAccess:async()=>roles.normalizeRoleTabAccess({[role]:{deals:"read",relations:"read"}})},
      "@/lib/relation-directory":{editableRecord:async()=>true}
    });
    const read=async()=>{const res=await POST(new Request("https://test.invalid",{method:"POST",headers:{"content-type":"application/json"},body:'{"quotesFor":"42"}'}));assert.equal(res.status,200);return (await res.json()).data.quotes.map(q=>q.id)};
    assert.deepEqual(await read(),["c","a"]);role="consultant";assert.deepEqual(await read(),["d","c","a"]);
  }finally{await db.close()}
});
