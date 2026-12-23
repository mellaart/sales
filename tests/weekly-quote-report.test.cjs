const {test}=require('node:test');const assert=require('node:assert/strict');const {PGlite}=require('@electric-sql/pglite');const mod=import('../scripts/weekly-quote-report.mjs');
test('Amsterdam week, safe HTML and amounts',async()=>{const {reportWeek,buildQuoteReport}=await mod;assert.equal(reportWeek(new Date('2026-12-13T23:30Z')),'2026-12-14');assert.equal(reportWeek(new Date('2026-12-13T22:30Z')),'2026-12-07');const r=buildQuoteReport([{customer_name:'<Klant>',quote_title:'Module',contact_name:'Aanvrager',monthly_total:25,implementation_total:100,created_at:'2026-12-08',accepted_at:'2026-12-10',archived_at:'2026-12-11',is_new:true,is_approved:true}],new Date('2026-12-14T07:00Z'));assert.match(r.text,/0 nieuwe offertes en 1 goedgekeurde offertes/);assert.match(r.text,/25,00 per maand/);assert.match(r.text,/100,00 eenmalig/);assert.match(r.text,/Klant akkoord \(gearchiveerd\)/);assert.match(r.html,/&lt;Klant&gt;/);assert.ok(!r.html.includes('<Klant>'));});
test('calendar week over DST, archived approvals and separate no-approval reporting',async()=>{const {REPORT_QUERY}=await mod;const db=new PGlite();try{await db.exec(`create table profiles(id text,full_name text,email text);create table app_settings(key text,payload jsonb);create table deals(id text,user_id text,sales_name text,created_at timestamptz,accepted_at timestamptz,accepted_by_name text,archived_at timestamptz);insert into deals values ('before',null,null,'2026-03-22T22:59:59Z',null,null,null),('start',null,null,'2026-03-22T23:00:00Z',null,null,null),('end',null,null,'2026-03-29T22:00:00Z',null,null,null),('archived',null,null,'2026-01-01','2026-03-29T21:59:59Z','Klant','2026-03-30'),('override',null,null,'2026-01-01','2026-03-25','Zonder akkoord doorgezet door test',null),('manual',null,null,'2026-01-01','2026-03-26','Handmatig akkoord vastgelegd door test','2026-03-30');`);const {rows}=await db.query(REPORT_QUERY,['2026-03-30T06:00:00Z']);assert.deepEqual(rows.filter(d=>d.is_new).map(d=>d.id),['start']);assert.deepEqual(rows.filter(d=>d.is_approved).map(d=>d.id),['archived']);assert.deepEqual(rows.filter(d=>d.is_manual).map(d=>d.id),['manual']);assert.deepEqual(rows.filter(d=>d.is_forwarded).map(d=>d.id),['override']);const {buildQuoteReport}=await mod;const report=buildQuoteReport(rows,new Date('2026-03-30T06:00:00Z'));assert.match(report.text,/1 offertes die zonder klantakkoord zijn doorgezet/);assert.match(report.text,/Afgelopen week zonder klantakkoord doorgezette offertes/);assert.match(report.html,/Zonder klantakkoord doorgezet/);assert.match(report.html,/Afgelopen week handmatig vastgelegde akkoorden/);assert.match(report.text,/Huidige status: Handmatig akkoord vastgelegd/);}finally{await db.close();}});
test('dry run and retry without duplicate recipients',async()=>{const {sendWeeklyQuoteReport}=await mod;let payload;const sent=[];const pool={query:async(sql,params)=>{if(sql.startsWith('select payload'))return {rows:payload?[{payload}]:[]};if(sql.startsWith('insert'))payload=JSON.parse(params[1]);return {rows:[]};}};const options={pool,now:new Date('2026-12-14T07:00Z'),send:async email=>{sent.push(email);if(email.startsWith('jesper'))throw Error('mail failed');}};await sendWeeklyQuoteReport({...options,dryRun:true});assert.deepEqual(sent,[]);assert.equal(payload,undefined);await assert.rejects(sendWeeklyQuoteReport(options),/mail failed/);await sendWeeklyQuoteReport({...options,send:async email=>sent.push(email)});assert.deepEqual(sent,['martijn@troublefree.nl','jesper@smarttrade.nl','jesper@smarttrade.nl']);await sendWeeklyQuoteReport({...options,send:async()=>assert.fail('duplicate')});});

test('offers created and approved in the reporting week appear only in their approval section', async () => {
  const { buildQuoteReport } = await mod;
  const report = buildQuoteReport([
    { customer_name: 'Klant digitaal', created_at: '2026-12-08', accepted_at: '2026-12-10', is_new: true, is_approved: true },
    { customer_name: 'Klant handmatig', created_at: '2026-12-08', accepted_at: '2026-12-10', is_new: true, is_manual: true },
    { customer_name: 'Klant zonder akkoord', created_at: '2026-12-08', accepted_at: '2026-12-10', is_new: true, is_forwarded: true },
    { customer_name: 'Klant nieuw', created_at: '2026-12-08', is_new: true },
    { customer_name: 'Klant eerder aangemaakt', created_at: '2026-12-01', accepted_at: '2026-12-10', is_approved: true },
  ], new Date('2026-12-14T07:00Z'));

  for (const body of [report.text, report.html]) {
    const [intro, newOffers, approved, manual, forwarded, open] = body.split(
      /Nieuwe offertes \(aanmaakdatum\)|Afgelopen week goedgekeurde offertes \(akkoorddatum\)|Afgelopen week handmatig vastgelegde akkoorden|Afgelopen week zonder klantakkoord doorgezette offertes \(doorzetdatum\)|Alle openstaande deals \(aanmaakdatum\)/,
    );
    assert.match(intro, /2 nieuwe offertes en 2 goedgekeurde offertes/);
    assert.match(newOffers, /Klant nieuw/);
    assert.match(newOffers, /Klant zonder akkoord/);
    assert.match(approved, /Klant digitaal/);
    assert.match(approved, /Klant eerder aangemaakt/);
    assert.match(manual, /Klant handmatig/);
    assert.match(forwarded, /Klant zonder akkoord/);
    assert.match(open, /Klant eerder aangemaakt/);
    assert.equal(body.match(/Klant digitaal/g).length, 1);
    assert.equal(body.match(/Klant handmatig/g).length, 1);
  }
});
