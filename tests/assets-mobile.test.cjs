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
    if (url.pathname==="/v3/api/asset_classes") return Response.json({data:[{id:114,name:"CCV"}]});
    assert.equal(url.pathname,"/v3/api/assets");
    const page=Number(url.searchParams.get("page"));
    return Response.json({data:pages[page-1],meta:{pagination:{total,current_page:page,total_pages:pages.length}}});
  }
});
const item={id:1,owner:42,name:"Starter",assetClass:114,quantity:2,serialNumber:"secret",description:"private Smart Connect 8"};
test("fully paginated mobile projection excludes private data, tracks future and retired assets",async()=>{
  const rows=await fixture([[item,{...item,id:2,decommissionedAt:"2001-01-01"}],[{...item,id:3,commissionedAt:"2099-01-01"}]]).loadAssetPreviews();
  assert.deepEqual(rows,[{id:"1",owner:"42",name:"Starter",assetClassId:"114",assetClass:"CCV",connections:8,quantity:2,futureStartDate:null},
    {id:"3",owner:"42",name:"Starter",assetClassId:"114",assetClass:"CCV",connections:8,quantity:2,futureStartDate:"2099-01-01"}]);
  await assert.rejects(fixture([[item],[item]]).loadAssetPreviews());
  await assert.rejects(fixture([[item]],2).loadAssetPreviews());
  await assert.rejects(fixture([[{...item,owner:undefined}]]).loadAssetPreviews());
});
test("shared scan, no changes, expired cursors, moved, added and removed assets",async()=>{
  let scans=0;
  const dir=load("lib/asset-directory.ts",{"@/lib/deal-assets":load("lib/deal-assets.ts"),"node:crypto":crypto,"@/lib/smart-trade-api":{loadAssetPreviews:async()=>{
    scans++;return [{id:"1",owner:"42",assetClassId:"401"},{id:"2",owner:"7"}];
  }}});
  assert.equal(dir.currentAssets(),null);
  assert.equal(dir.currentAssets(),null);
  await new Promise(setImmediate);
  const snapshot=dir.currentAssets();
  assert.equal(scans,1);
  assert.deepEqual(dir.currentAssets(true).entries.map(row=>row.provider),["Worldline"]);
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
  tabs=["assetDirectory"];
  assert.equal(await call(),202);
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
const planner=load("lib/planner-asset.ts");
const client=(window)=>load("lib/mobile-assets.ts",{"./planner-asset":planner},{window,setTimeout:fn=>fn()});
test("local quote data handles initial sync, permissions, zero assets and stale selection",async()=>{
  let calls=0;
  const ios=client({webkit:{messageHandlers:{quoteAssets:{postMessage:async owner=>{
    assert.equal(owner,"42");
    if(++calls===1) return null;
    return [{id:"10",name:"Smart Trade Basic connect Suite MKB (BV)",assetClassId:"114",quantity:2}];
  }}}}});
  const rows=await ios.localQuoteAssets("42",()=>true);
  assert.equal(calls,2);
  assert.equal(rows[0].name,"Smart Trade Basic module - Suite MKB koppeling (BV)");
  assert.equal(rows[0].id,"10");
  assert.equal(rows[0].assetClassId,"114");
  const actual={...rows[0],contractPricing:{monthly:123},serialNumber:"private"};
  assert.ok(ios.sameLocalAssets(rows,[actual]));
  for(const field of [{quantity:1},{id:"11"},{assetClassId:"55"},{futureStartDate:"2028-01-01"}]) {
    assert.ok(!ios.sameLocalAssets(rows,[{...actual,...field}]));
  }
  assert.ok(!ios.sameLocalAssets(rows,[]));
  const android=client({smartTradeAssets:async()=>[]});
  assert.deepEqual(await android.localQuoteAssets("42",()=>true),[]);
  assert.equal(client({}).hasMobilePortal(),false);
  await assert.rejects(client({Trade:{}}).localQuoteAssets("42",()=>true),/lokale assets/);
  await assert.rejects(ios.localQuoteAssets("42",()=>false));
  assert.equal(calls,2);
});
test("selecting a relation makes no live asset request in either app; website still fetches",async()=>{
  const source=fs.readFileSync("components/assets-dashboard-current.tsx","utf8");
  const selection=source.slice(source.indexOf("  async function handleSelectRelation("),source.indexOf("  function handleSelectAdministration("));
  const code=ts.transpileModule(selection,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
  const row={id:"12",name:"Smart Trade Starter",assetClass:"Starter"};
  for(const window of [{smartTradeAssets:async()=>[row]},{webkit:{messageHandlers:{quoteAssets:{postMessage:async()=>[row]}}}},{}]){
    const api=client(window);
    const calls=[];
    let result;
    const context={
      ...Object.fromEntries([...selection.matchAll(/\b(set[A-Z]\w+)\(/g)].map(([,name])=>[name,()=>{}])),
      ...api, relationRequestRef:{current:0},travelPostcodeManuallyEditedRef:{},pinQuote:false,
      normalizePostcodePrefix:()=>"",defaultWorldlineQuote:()=>({}),getInitialServiceCostQuantities:()=>({}),
      fetch:async url=>{calls.push(url);return Response.json({});},
      fetchQuoteAssets:async()=>{calls.push("live-assets");return [row]},
      getAdministrationAssets:a=>a,getVisibleAssets:a=>a,applyModuleDependencies:a=>a,
      getModuleKeysFromAssets:()=>[],getCustomerPortalKeysFromAssets:()=>[],modules:[],pricingConfig:{},
      setAssets:rows=>{result=rows},setAssetStatus:message=>{if(message) throw Error(message)}
    };
    const select=new Function(...Object.keys(context),code+"\nreturn handleSelectRelation;")(...Object.values(context));
    await select({id:"42",name:"Demo"});
    assert.equal(result[0].id,"12");
    assert.equal(calls.filter(call=>call==="live-assets" || call.includes("/assets/")).length,api.hasMobilePortal()?0:1);
  }
  const transfer=source.slice(source.indexOf("async function handleSendExpansionsToDeals"),source.indexOf("function renderModuleImplementationRows"));
  assert.equal(transfer.match(/await fetchQuoteAssets\(/g).length,1);
  assert.match(transfer,/currentMonthly: verifiedPrices.monthly/);
});
test("final check runs once, prevents stale saves and uses current prices", async()=>{
  const source=fs.readFileSync("components/assets-dashboard-current.tsx","utf8");
  const check=source.slice(source.indexOf("      const request = relationRequestRef.current;"),source.indexOf("      const finalPackage = targetPackage"));
  const body=ts.transpileModule("async function verify(){"+check+"return verifiedPrices;}",{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
  const old={id:"1",name:"Starter",quantity:1};
  const api=client({smartTradeAssets:async()=>[old]});
  let calls=0, updated, message;
  const run=async(actual)=>{
    const ctx={...api,relationRequestRef:{current:1},selectedRelation:{id:"42"},pinQuote:false,
      fetchQuoteAssets:async id=>{calls++;assert.equal(id,"42");return actual()},
      assets:[old],usingLocalAssets:true,selectedAdministration:"",modules:[],currentModuleKeys:[],
      selectedModuleKeys:[],currentCustomerPortalKeys:[],selectedCustomerPortalOptionKeys:[],pricingConfig:{},
      getAdministrationAssets:a=>a,getVisibleAssets:a=>a,getVisibleFutureAssets:()=>[],
      applyModuleDependencies:a=>a,getModuleKeysFromAssets:()=>[],getScheduledModuleDates:()=>new Map(),
      setSelectedModuleKeys:()=>{},getCustomerPortalKeysFromAssets:()=>[],setSelectedCustomerPortalOptionKeys:()=>{},
      setAssets:a=>{updated=a},setAssetStatus:()=>{},setUsingLocalAssets:()=>{},setTransferStatus:s=>{message=s},
      getRelationCurrentPrices:rows=>rows[0].contractPricing
    };
    return new Function(...Object.keys(ctx),body+";return verify();")(...Object.values(ctx));
  };
  assert.deepEqual(await run(()=>[{...old,contractPricing:{monthly:95}}]),{monthly:95});
  assert.equal(calls,1);
  assert.equal(await run(()=>[]),undefined);
  assert.deepEqual(updated,[]);
  assert.match(message,/gewijzigd/);
  assert.equal(calls,2);
  await assert.rejects(run(()=>{throw Error("offline")}),/offline/);
  assert.equal(calls,3);
});
test("asset directory is app-only, independent, read-only and respects revocation",()=>{
  const api=load('lib/role-tabs.ts');
  for(const [choice,expected] of [[undefined,'read'],['write','read'],['none','none']]){
    const map=api.normalizeRoleTabAccess({consultant:{relations:'read',assets:'write',assetDirectory:choice}});
    assert.equal(map.consultant.assetDirectory,expected);
    assert.ok(!api.getAccessibleTabs('consultant',map).some(t=>t.key==='assetDirectory'));
  }
  const {assetProvider}=load('lib/deal-assets.ts');
  for(const [assetClassId,provider] of [['114','CCV'],['113','Worldline'],['401','Worldline'],['30','Smart Trade']])
    assert.equal(assetProvider({assetClassId}),provider);
  assert.equal(assetProvider({name:'Smart Trade Starter'}),'Smart Trade');
  assert.equal(assetProvider({assetClass:'CCV terminal'}),'CCV');
  assert.equal(assetProvider({name:'Overig'}),null);
  assert.equal(assetProvider({assetClass:'Hosting Business',name:'worldline.example.nl'}),null);
  assert.equal(assetProvider({assetClass:'SSL certificaat',name:'worldline.example.nl'}),null);
  assert.equal(assetProvider({assetClass:'Pin terminal',name:'Worldline RX5000'}),'Worldline');
});
