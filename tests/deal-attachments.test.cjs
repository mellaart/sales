const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const ts=require('typescript');
const {PGlite}=require('@electric-sql/pglite');
function load(file,deps={}) { const m={exports:{}}; new Function('module','exports','require',ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(m,m.exports,n=>{assert.ok(n in deps,n);return deps[n];}); return m.exports; }
const shared=load('lib/deal-attachments.ts');
test('attachment validation rejects empty, oversized and unsupported files',()=>{
 for(const name of ['plan.pdf','scope.docx','budget.xlsx','schema.PNG']) assert.equal(shared.validateDealAttachment({name,size:10}),'');
 for(const file of [{name:'x.pdf',size:0},{name:'x.pdf',size:26*1024*1024},{name:'x.html',size:1},{name:'x.pdf.exe',size:1}]) assert.ok(shared.validateDealAttachment(file));
});
test('attachments retain files and send choices, enforce deal access, and upload retries do not duplicate',async()=>{
 const db=new PGlite(); const files=new Map();
 const dealId='11111111-1111-4111-8111-111111111111';
 const otherDealId='22222222-2222-4222-8222-222222222222';
 const fileId='33333333-3333-4333-8333-333333333333';
 const internalId='44444444-4444-4444-8444-444444444444';
 let allowed=true, userId='owner';
 try {
  await db.exec(`create table deals(id uuid primary key); insert into deals values ('${dealId}'),('${otherDealId}');`);
  const schema=fs.readFileSync('lib/local-db.ts','utf8').match(/create table if not exists public\.deal_attachments \([\s\S]+?\);/)[0];
  await db.exec(schema);
  const storage={writeStoredFile:async(b,p,data)=>files.set(p,data),removeStoredFiles:async(b,paths)=>paths.forEach(p=>files.delete(p)),readStoredFile:async(b,p)=>{if(!files.has(p))throw Error('missing');return files.get(p);}};
  const auth={requireLocalUser:async()=>({ok:true,user:{id:userId,user_metadata:{},email:'owner@example.test'},profile:{role:'sales'}}),canReadAllDeals:()=>false,isLocalAdmin:()=>false};
  const deps={
   'next/server':{NextResponse:{json:(body,init)=>({body,...init})}},
   '@/lib/local-db':{query:(s,a)=>db.query(s,a),withTransaction:fn=>db.transaction(fn)},
   '@/lib/local-auth':auth,
   '@/lib/local-table':{executeLocalTableQuery:async()=>({data:allowed?{id:dealId,user_id:'owner'}:null})},
   '@/lib/local-storage':storage,
   '@/lib/deal-attachments':shared,
   '@/lib/implementation-files':load('lib/implementation-files.ts'),
  };
  const server=load('lib/deal-attachments-server.ts',deps);deps['@/lib/deal-attachments-server']=server;
  const api=load('app/api/deals/[dealId]/attachments/route.ts',deps);
  const item=load('app/api/deals/[dealId]/attachments/[fileId]/route.ts',deps);
  const context=(id=fileId,deal=dealId)=>({params:Promise.resolve({dealId:deal,fileId:id})});
  const post=async(id=fileId,send=true)=>{const form=new FormData();form.set('id',id);form.set('file',new File(['scope'], 'scope.pdf',{type:'application/pdf'}));form.set('sendWithQuote',String(send));return api.POST(new Request('https://example.test',{method:'POST',body:form}),context());};
  assert.equal((await post()).status,201); assert.equal((await post()).status,201);
  assert.equal((await api.GET(new Request('https://example.test'),context())).body.attachments.length,1);
  assert.equal(files.size,1);
  await post(internalId,false);
  assert.equal((await server.getDealEmailAttachments(dealId)).length,1);
  assert.equal((await server.getDealEmailAttachments(dealId))[0].fileContent.toString(),'scope');
  const download=await item.GET(new Request('https://example.test'),context());assert.equal(await download.text(),'scope');assert.match(download.headers.get('Content-Disposition'),/attachment/);
  assert.equal((await item.GET(new Request('https://example.test'),context(fileId,otherDealId))).status,404);
  const patch=new Request('https://example.test',{method:'PATCH',body:JSON.stringify({sendWithQuote:false})});
  assert.equal((await item.PATCH(patch,context())).status,200);assert.equal((await server.getDealEmailAttachments(dealId)).length,0);
  userId='assigned-consultant';assert.equal((await post()).status,403);
  userId='owner';allowed=false;assert.equal((await post()).status,404);assert.equal((await api.GET(new Request('https://example.test'),context())).status,404);
  allowed=true;
  await db.query('update deal_attachments set file_size=$1 where id=$2',[shared.DEAL_ATTACHMENT_MAX_TOTAL,fileId]);
  assert.equal((await post('55555555-5555-4555-8555-555555555555')).status,400);
  assert.equal((await item.DELETE(new Request('https://example.test',{method:'DELETE'}),context())).status,200);assert.equal(files.has(`${dealId}/${fileId}`),false);
 } finally {await db.close();}
});

test('quote email endpoint attaches stored selected files and refuses inaccessible deals',async()=>{
 let allowed=true, sent=null;
 const extra=[{fileName:'scope.pdf',contentType:'application/pdf',fileContent:Buffer.from('scope')}];
 const api=load('app/api/outlook/drafts/route.ts',{
  'next/server':{NextResponse:{json:(body,init)=>({body,...init})}},
  '@/lib/deal-attachments-server':{requireDealAttachmentAccess:async()=>allowed?{ok:true}:{ok:false,status:404,error:'Deal niet toegankelijk.'},getDealEmailAttachments:async()=>extra},
  '@/lib/local-auth':{requireLocalUser:async()=>({ok:true,user:{id:'owner',user_metadata:{},email:'owner@example.test'},profile:{}})},
  '@/lib/worldline-access-server':{},'@/lib/worldline-return-pin-server':{},'@/lib/customer-intake-server':{},'@/lib/local-db':{},
  '@/lib/outlook-server':{createOutlookDraft:async(req,id,input)=>{sent=input;return 'https://outlook.example.test';},OutlookReconnectRequiredError:class extends Error{}},
 });
 const request=()=>{const form=new FormData();for(const [key,value] of Object.entries({dealId:'11111111-1111-4111-8111-111111111111',recipientEmail:'customer@example.test',customerName:'Customer',approvalUrl:'https://example.test/approval'}))form.set(key,value);form.set('attachment',new File(['quote'],'quote.pdf',{type:'application/pdf'}));return new Request('https://example.test/api/outlook/send',{method:'POST',body:form});};
 assert.equal((await api.POST(request())).status,201);assert.deepEqual(sent.attachments,extra);assert.equal(sent.fileName,'quote.pdf');assert.equal(sent.sendImmediately,true);
 allowed=false;sent=null;assert.equal((await api.POST(request())).status,404);assert.equal(sent,null);
});
