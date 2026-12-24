const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
function load(file, deps = {}) {
  const mod = { exports: {} };
  new Function('module', 'exports', 'require', ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText)(mod, mod.exports, key => { assert.ok(key in deps, key); return deps[key]; });
  return mod.exports;
}
const iban = load('lib/iban.ts');
const form = { deliveryName:'Test', deliveryStreet:'Straat', deliveryNumber:'1', deliveryPostcode:'1234AB', deliveryCity:'Stad', contactEmail:'test@example.test', directDebit:'yes', directDebitConsent:'accepted', directDebitBankAccount:'NL91 ABNA 0417 1643 00', directDebitAccountHolder:'Test' };
const evidence = { mandateReference:'R002531D001', acceptedAt:'2026-12-03', iban:form.directDebitBankAccount, accountHolder:'Test' };
const mandate = { reference:evidence.mandateReference, iban:'NL91ABNA0417164300', type:'RECURRENT', scheme:'CORE' };
function setup({ addresses = [], mandates = [], failAddress = false, failMandate = false, hideSaved = false } = {}) {
  const calls = [];
  const api = load('lib/smart-trade-relations.ts', {
    '@/lib/iban':iban,
    '@/lib/smart-trade-pull-test': {
      getSmartTradePullConfig:() => ({baseUrl:'https://example.test/v3/api'}),
      getSmartTradePullHeaders:() => ({}),
      fetchWithSmartTradeTimeout:async (url, headers, env, options) => {
        const path = new URL(url).pathname;
        const method = options.method;
        const body = options.body ? JSON.parse(options.body) : null;
        calls.push({path,method,body});
        let data = {};
        if (path.endsWith('/addresses')) {
          if (method === 'GET') data = addresses;
          else if(failAddress) return Response.json({message:'Adres ongeldig'}, {status:422});
          else addresses.push({...body,id:1});
        } else if (/\/addresses\/1$/.test(path)) { addresses[0] = {...body,id:1}; }
        else if (path.endsWith('/contactpersons') && method === 'GET') data = [];
        else if (path.endsWith('/mandates')) {
          if (method === 'GET') data = mandates;
          else {
            if(failMandate) return Response.json({errors:{relation:['Contactadres vereist']}}, {status:422});
            if(!hideSaved) mandates.push({...body,id:3});
          }
        }
        return Response.json({data}, {status:method === 'POST' ? 201 : 200});
      },
    },
  });
  return {api,calls,addresses,mandates};
}
test('new relation saves a contact address before sending a flat mandate and verifies it', async () => {
  const c=setup();
  const result=await c.api.syncCustomerIntakeToSmartTrade(2531,form,evidence);
  assert.equal(result.mandate,'created');
  const posts=c.calls.filter(x=>x.method==='POST');
  assert.ok(posts.findIndex(x=>x.path.endsWith('/addresses')) < posts.findIndex(x=>x.path.endsWith('/mandates')));
  assert.deepEqual(posts.find(x=>x.path.endsWith('/mandates')).body,mandate);
  assert.ok(c.calls.at(-1).method==='GET' && c.calls.at(-1).path.endsWith('/mandates'));
  assert.equal((await c.api.syncCustomerIntakeToSmartTrade(2531,form,evidence)).mandate,'unchanged');
  assert.equal(c.calls.filter(x=>x.method==='POST' && x.path.endsWith('/mandates')).length,1);
});
test('a matching delivery address without contact role is repaired', async()=>{
  const c=setup({addresses:[{id:1,street:'Straat',number:'1',postcode:'1234AB',city:'Stad',isDelivery:true,isContact:false}]});
  await c.api.syncCustomerIntakeToSmartTrade(2531,form,evidence);
  assert.equal(c.addresses[0].isContact,true);
});
test('a separate postal address becomes the contact address',async()=>{
  const c=setup();
  await c.api.syncCustomerIntakeToSmartTrade(2531,{...form,postalStreet:'Post',postalNumber:'2',postalPostcode:'2222AA',postalCity:'Stad'},evidence);
  assert.equal(c.addresses[0].isContact,false);
  assert.equal(c.addresses[1].isContact,true);
});
test('no consent, missing evidence and mismatched evidence cannot create a mandate',async()=>{
  for(const [f,e] of [[{...form,directDebitConsent:''},evidence],[form,null],[form,{...evidence,iban:'NL02ABNA0123456789'}]]) {
    const c=setup();await assert.rejects(c.api.syncCustomerIntakeMandate(2531,f,e),/opgeslagen incassomachtiging/);
    assert.equal(c.calls.length,0);
  }
});
test('declining direct debit leaves mandates untouched',async()=>{
  const c=setup();assert.equal(await c.api.syncCustomerIntakeMandate(2531,{...form,directDebit:'no'},null),'skipped');assert.equal(c.calls.length,0);
});
test('a reference collision does not overwrite or create a mandate',async()=>{
  const c=setup({mandates:[{...mandate,type:'ONE-OFF'}]});
  await assert.rejects(c.api.syncCustomerIntakeMandate(2531,form,evidence),/andere incassogegevens/);
  assert.ok(c.calls.every(x=>x.method==='GET'));
});
test('missing contact address and failed address writes prevent mandate creation',async()=>{
  const c=setup();await assert.rejects(c.api.syncCustomerIntakeMandate(2531,form,evidence),/geen contactadres/);
  const d=setup({failAddress:true});await assert.rejects(d.api.syncCustomerIntakeToSmartTrade(2531,form,evidence),/Adres ongeldig/);
  assert.ok([...c.calls,...d.calls].every(x=>!(x.method==='POST' && x.path.endsWith('/mandates'))));
});
test('validation failures and unconfirmed writes cannot report successful sync',async()=>{
  for(const options of [{failMandate:true},{hideSaved:true}]) {
    const c=setup(options);await assert.rejects(c.api.syncCustomerIntakeToSmartTrade(2531,form,evidence),/Contactadres vereist|niet worden bevestigd/);
  }
});
test('sync locks before reading evidence and persists mandate errors as a failed sync',async()=>{
  for(const failure of [false,true]) {
    const events=[];
    const client={query:async(sql,params)=>{
      events.push({sql,params});
      if(sql.includes('select ci.*'))return {rows:[{id:'intake',smart_trade_relation_id:2531,submitted_at:'2026-12-03',form_data:form,direct_debit_mandate:evidence}]};
      return {rows:[]};
    }};
    const api=load('lib/customer-intake-server.ts',{
      'node:crypto':require('node:crypto'),
      '@/lib/local-auth':{},
      '@/lib/local-db':{withAdvisoryLock:async(key,fn)=>{events.push({key});return fn(client);}},
      '@/lib/customer-intake':{normalizeCustomerIntakeData:x=>x},
      '@/lib/customer-intake-attachment':{},
      '@/lib/smart-trade-relations':{syncCustomerIntakeToSmartTrade:async(id,data,stored)=>{
        assert.equal(id,2531); assert.equal(stored.mandateReference,evidence.mandateReference);
        assert.equal(stored.iban,evidence.iban);
        if(failure) throw new Error('Mandate rejected');
        return {mandate:'created'};
      }},
    });
    const result=await api.syncSubmittedCustomerIntake('intake');
    assert.equal(result.ok,!failure);
    assert.equal(events[0].key,'customer-intake-sync:intake');
    assert.match(events[1].sql,/select ci/);
    assert.deepEqual(events.at(-1).params,['intake',failure?'Mandate rejected':null]);
  }
});
