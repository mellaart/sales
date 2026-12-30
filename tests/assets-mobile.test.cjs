const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
function load(file, deps = {}, globals = {}) {
  const m = { exports: {} };
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  new Function('module', 'exports', 'require', ...Object.keys(globals), code)(m, m.exports, n => deps[n] ?? {}, ...Object.values(globals));
  return m.exports;
}
const crypto = require("node:crypto");
const fixture = (pages,total=pages.flat().length) => load("lib/smart-trade-api.ts",{},{
  process:{env:{SMART_TRADE_API_BASE_URL:"https://test.invalid/v3/api", SMART_TRADE_COMPANY_KEY:"test", SMART_TRADE_API_USER:"test", SMART_TRADE_API_PASSWORD:"test"}},
  fetch: async input=>{
    const url=new URL(input);
    assert.equal(url.pathname,"/v3/api/assets");
    const page=Number(url.searchParams.get("page"));
    return Response.json({data:pages[page-1],meta:{pagination:{total,current_page:page,total_pages:pages.length}}});
  }
});
const item={id:1,owner:42,name:"Starter",quantity:2,serialNumber:"secret",description:"private"};
test("fully paginated mobile projection excludes private data, tracks future and retired assets",async()=>{
  const rows=await fixture([[item,{...item,id:2,decommissionedAt:"2001-01-01"}],[{...item,id:3,commissionedAt:"2099-01-01"}]]).loadAssetPreviews();
  assert.deepEqual(rows,[{id:"1",owner:"42",name:"Starter",quantity:2,futureStartDate:null},
    {id:"3",owner:"42",name:"Starter",quantity:2,futureStartDate:"2099-01-01"}]);
  await assert.rejects(fixture([[item],[item]]).loadAssetPreviews());
  await assert.rejects(fixture([[item]],2).loadAssetPreviews());
  await assert.rejects(fixture([[{...item,owner:undefined}]]).loadAssetPreviews());
});
test("shared scan, no changes, expired cursors, moved, added and removed assets",async()=>{
  let scans=0;
  const dir=load("lib/asset-directory.ts",{"node:crypto":crypto,"@/lib/smart-trade-api":{loadAssetPreviews:async()=>{
    scans++;return [{id:"1",owner:"42"},{id:"2",owner:"7"}];
  }}});
  assert.equal(dir.currentAssets(),null);
  assert.equal(dir.currentAssets(),null);
  await new Promise(setImmediate);
  const snapshot=dir.currentAssets();
  assert.equal(scans,1);
  const all=dir.assetChanges(snapshot,"");
  assert.equal(all.updated.length,2);
  assert.deepEqual(dir.assetChanges(snapshot,all.cursor),{cursor:all.cursor,updated:[],removed:[]});
  assert.deepEqual(dir.assetChanges(snapshot,"lost"),{needVersions:true});
  assert.deepEqual(dir.assetChanges(snapshot,"lost",{"1":all.updated[0].version,"3":"old"}),
    {cursor:all.cursor,updated:[all.updated[1]],removed:["3"]});
  const moved={id:"1",owner:"2",version:"new"};
  assert.deepEqual(dir.assetChanges({cursor:"new",entries:[moved]},all.cursor),
    {cursor:"new",updated:[moved],removed:["2"]});
});
test("access requires session and both permissions before the scan",async()=>{
  let tabs=[],session=null;
  const route=load("app/api/local/assets/route.ts",{
    "@/lib/local-auth":{getLocalSessionFromRequest:async()=>session},
    "@/lib/role-tabs":{USER_ROLES:["sales"],canAccessTab:(_,tab)=>tabs.includes(tab)},
    "@/lib/role-tab-access-storage":{readLocalRoleTabAccess:async()=>({})},
    "@/lib/asset-directory":{currentAssets:()=>null}
  });
  const call=async(body={cursor:""})=> (await route.POST(new Request("https://test.invalid",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)}))).status;
  assert.equal(await call(),401);
  session={user:{user_metadata:{role:"sales"}}};
  for(tabs of [["assets"],["relations"],[]]) assert.equal(await call(),403);
  tabs=["assets","relations"];
  assert.equal(await call({cursor:"x",versions:{bad:"x"}}),400);
  assert.equal(await call(),202);
});
test("both mobile bridges and changed prices before quote transfer",async()=>{
  const window={};
  const api=load("lib/mobile-assets.ts",{},{window});
  assert.equal(await api.mobileAssets("1"),null);
  window.webkit={messageHandlers:{quoteAssets:{postMessage:async id=>[{name:id}]}}};
  assert.deepEqual(await api.mobileAssets("1"),[{name:"1"}]);
  window.smartTradeAssets=async()=>[{name:"Android"}];
  assert.deepEqual(await api.mobileAssets("2"),[{name:"Android"}]);
  const a={id:"1",contractPricing:{monthly:10}},b={id:"2"};
  assert.ok(api.sameQuoteAssets([a,b],[b,a]));
  assert.ok(!api.sameQuoteAssets([a],[{...a,contractPricing:{monthly:20}}]));
  assert.ok(!api.sameQuoteAssets([a,b],[b]));
});
