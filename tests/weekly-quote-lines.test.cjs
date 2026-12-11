const {test} = require('node:test');
const assert = require('node:assert/strict');
const mod = import('../scripts/weekly-quote-lines.mjs');

test('all expansion and miscellaneous rows remain visible, without unrelated standard package rows', async()=>{
  const {quoteLines} = await mod;
  const expansion = Array.from({length:30},(_,index)=>({group:'Diversen',label:`Werkregel ${index+1}`,quantity:1,amount:0,cadence:'once'}));
  const lines=quoteLines({package_name:'Basic',modules:[{name:'Niet op deze offerte',qty:1}],calculator_inputs:{assetsExpansion:{lines:expansion},developmentLines:[{description:'Extra ontwikkeling',hours:2.5}],travelCostTotal:40}});
  assert.equal(lines.length,32);
  assert.match(lines[29],/Werkregel 30/);
  assert.ok(lines.includes('2,5 uur — Extra ontwikkeling'));
  assert.ok(lines.includes('Reiskosten'));
  assert.ok(!lines.some(line=>line.includes('Niet op deze offerte') || line.includes('1ste gebruiker')));
});

test('standard quote includes users, support, every module, portal, connections, administrations and implementation', async()=>{
  const {quoteLines} = await mod;
  const lines=quoteLines({package_name:'Premium',total_users:4,modules:[{key:'mailchimp',qty:1},{name:'Gratis module',qty:2,monthlyPrice:0}],calculator_inputs:{chauffeurExtraUsers:1,planningAppUsers:3,customerPortalOptions:[{name:'Facturen betalen'}],smartConnectPricing:{baseTier:{connections:5},extraConnections:2},extraAdministrations:2,extraAdministrationNames:['Holding','Werkmaatschappij'],implementationDays:3,developmentLines:[{description:'Maatwerk',hours:4}]}});
  for(const label of ['1x Smart Trade Premium 1ste gebruiker','2x Smart Trade Premium Extra gebruiker','1x Licentie extra gebruiker (chauffeursmodule)','3x Planningapp gebruiker','1x Smart Trade Premium Supportcontract 1ste gebruiker','2x Gratis module','1x Klantportaal - Facturen betalen','1x Smart Connect - 5 connecties','2x Smart Connect extra connectie','1x Smart Trade Premium extra administratie (Holding)','1x Smart Trade Premium extra administratie (Werkmaatschappij)','Implementatie Smart Trade Premium — 3 dagen','4 uur — Maatwerk']) assert.ok(lines.includes(label),label);
  assert.ok(lines.some(line=>/mailchimp/i.test(line)));
  const noSupport=quoteLines({package_name:'Basic',calculator_inputs:{includeSupport:false}});
  assert.ok(!noSupport.some(line=>line.includes('Supportcontract')));
});

test('report renders multiline quote cells safely in every section',async()=>{
  const {buildQuoteReport}=await import('../scripts/weekly-quote-report.mjs');
  const deal={quote_title:'Voorstel',created_at:'2026-12-01',accepted_at:'2026-12-02',is_new:true,is_forwarded:true,calculator_inputs:{quoteLayout:'miscellaneous',assetsExpansion:{lines:[{group:'Diversen',quantity:1,label:'Eerste <regel>\nVervolg',cadence:'once'},{group:'Diversen',quantity:2,label:'Tweede regel',cadence:'once'}]}}};
  const report=buildQuoteReport([deal],new Date('2026-12-07T08:00:00Z'));
  assert.equal((report.html.match(/Tweede regel/g)||[]).length,3);
  assert.match(report.html,/Voorstel<br>• 1x Eerste &lt;regel&gt;<br>Vervolg/);
  assert.match(report.text,/Voorstel\n• 1x Eerste <regel>\nVervolg/);
  assert.ok(!report.html.includes('<regel>'));
  assert.ok(!report.html.includes('Aanvrager'));
});
