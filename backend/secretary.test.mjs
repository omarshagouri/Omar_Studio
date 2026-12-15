import test from 'node:test'
import { Buffer } from 'node:buffer'
import assert from 'node:assert/strict'
import { handleRequest } from './service.mjs'
import { decodeMailbox, fingerprint, secretary } from './secretary.mjs'
const env={STUDIO_ACCESS_TOKEN:'x'.repeat(32),WM_TOKEN:'mock-token'}
const owner='owner@example.invalid',sheetId='synthetic-sheet-id-123456789'
const pin=await fingerprint(owner,sheetId)
const run=(request,provider)=>secretary(request,true,env,provider,new URL(request.url).pathname.endsWith('/readiness'),async r=>Buffer.from(await r.arrayBuffer()),pin)
const requestHeader=['request_id','created_at_utc','type','prompt','nonce','approval_scope','status','source','schema_version']
const resultHeader=['request_id','nonce','processed_at_utc','processor','status','answer','departure_local','preparation_local','schema_version']
const poc=['DOT-POC-001','2026-12-15T08:06:05Z','synthetic_planning','Fictional question','bridge-test-Q7M4','calculate_only','COMPLETED','chatgpt_poc','1']
const pocResult=['DOT-POC-001','bridge-test-Q7M4','2026-12-15T08:07:37Z','Dot','COMPLETED','Correct answer','13:30','13:10','1']
const input={requestId:'DOT-test-advisory-1234',prompt:'A private advisory question'}
const req=(path='/v1/secretary/bridge',method='GET',token=env.STUDIO_ACCESS_TOKEN,body=input)=>new Request('https://example.invalid'+path,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},...(method==='POST'&&{body:JSON.stringify(body)})})
const sheet=(requests,results)=>({spreadsheetId:sheetId,valueRanges:[{range:'Requests!A1:I1000',values:[requestHeader,...requests]},{range:'Results!A1:I1000',values:[resultHeader,...results]}]})
function mock({shared=false,otherOwner=false,wrongFile=false,requests=[poc],results=[pocResult]}={}){
  let writes=0
  const provider=async(input,options={})=>{
    const u=new URL(input)
    assert.equal(options.redirect,'manual')
    if(u.hostname==='studio.ampcorex.com'){
      assert.equal(options.headers.Authorization,'Bearer mock-token')
      assert.match(u.pathname,/studio_google_(client_id|client_secret|refresh_token)$/)
      return Response.json('mock-google-credential')
    }
    if(u.hostname==='oauth2.googleapis.com'){assert.equal(options.method,'POST');return Response.json({access_token:'mock-access'})}
    assert.equal(options.headers.Authorization,'Bearer mock-access')
    if(u.pathname==='/drive/v3/about')return Response.json({user:{emailAddress:otherOwner?'other@example.invalid':owner}})
    if(u.pathname==='/drive/v3/files'){
      assert.match(u.searchParams.get('q'),/name = 'Omar Studio — Secretary Bridge \(PoC\)' and 'me' in owners/)
      assert.equal(u.searchParams.get('fields'),'nextPageToken,files(id)')
      return Response.json({files:[{id:wrongFile?'synthetic-unapproved-file-id-9999':sheetId}]})
    }
    if(u.pathname==='/drive/v3/files/'+sheetId)return Response.json({id:sheetId,mimeType:'application/vnd.google-apps.spreadsheet',shared,trashed:false,capabilities:{canEdit:true},owners:[{emailAddress:owner}],permissions:[{type:'user',role:'owner',emailAddress:owner}]})
    if(u.pathname.endsWith('/values:batchGet')){
      assert.deepEqual(u.searchParams.getAll('ranges'),['Requests!A1:I1000','Results!A1:I1000'])
      return Response.json(sheet(requests,results))
    }
    if(u.pathname.endsWith(':append')){
      assert.equal(options.method,'POST');assert.equal(u.searchParams.get('valueInputOption'),'RAW')
      const row=JSON.parse(options.body).values[0];assert.equal(row[5],'advice_only');assert.equal(row[6],'PENDING')
      writes++;requests.push(row)
      return Response.json({spreadsheetId:sheetId,updates:{updatedRows:1}})
    }
    assert.fail('Unexpected provider')
  }
  return {provider,requests,results,writes:()=>writes}
}
test('Secretary blocks anonymous, unsupported methods and invalid writes before provider calls',async()=>{
  const never=()=>assert.fail('Unexpected upstream call')
  for(const path of ['/v1/secretary/bridge','/v1/secretary/readiness']){
    assert.equal((await handleRequest(req(path,'GET','wrong'),env,never)).status,401)
    assert.equal((await handleRequest(req(path,'POST','wrong'),env,never)).status,401)
  }
  assert.equal((await handleRequest(req('/v1/secretary/readiness','POST'),env,never)).status,405)
  assert.equal((await handleRequest(req('/v1/secretary/bridge','POST',env.STUDIO_ACCESS_TOKEN,{...input,scope:'execute'}),env,never)).status,400)
})
test('Secretary validates private owner and reads historic fixture without exposing content to readiness',async()=>{
  const good=mock()
  const readiness=await run(req('/v1/secretary/readiness'),good.provider)
  assert.equal(readiness.status,200)
  assert.deepEqual(await readiness.json(),{ownerPrivate:true,mailboxReadable:true,fixtureVerified:true})
  const res=await run(req(),good.provider)
  assert.equal(res.status,200);assert.equal(res.headers.get('cache-control'),'private, no-store');assert.equal(res.headers.get('access-control-allow-origin'),null)
  assert.deepEqual((await res.json()).items,[])
  for(const opts of [{shared:true},{otherOwner:true},{wrongFile:true}]){
    const denied=mock(opts)
    assert.equal((await run(req('/v1/secretary/bridge','POST'),denied.provider)).status,502)
    assert.equal(denied.writes(),0)
    const diagnostic=await run(req('/v1/secretary/readiness'),denied.provider)
    assert.equal(diagnostic.status,502)
    assert.deepEqual(await diagnostic.json(),{error:'Secretary readiness failed',stage:opts.shared?'owner_acl':'mailbox_lookup'})
  }
})
test('Secretary appends raw advisory request, verifies readback and retries without another write',async()=>{
  const m=mock()
  const res=await run(req('/v1/secretary/bridge','POST'),m.provider)
  assert.equal(res.status,200)
  const data=await res.json();assert.equal(data.accepted,input.requestId);assert.equal(data.snapshot.pendingCount,1)
  assert.equal(data.snapshot.items[0].status,'PENDING');assert.ok(!JSON.stringify(data).includes(sheetId))
  assert.equal((await run(req('/v1/secretary/bridge','POST'),m.provider)).status,200)
  assert.equal(m.writes(),1)
  assert.equal((await run(req('/v1/secretary/bridge','POST',env.STUDIO_ACCESS_TOKEN,{...input,prompt:'Changed'}),m.provider)).status,409)
  assert.equal(m.writes(),1)
  const row=m.requests[1]
  m.results.push([row[0],row[4],'2026-12-15T09:00:00Z','Dot','COMPLETED','A verified answer','','','1'])
  let value=await (await run(req(),m.provider)).json()
  assert.equal(value.items[0].status,'REVIEW');assert.equal(value.items[0].answer,null)
  row[6]='COMPLETED'
  value=await (await run(req(),m.provider)).json()
  assert.equal(value.items[0].answer,'A verified answer');assert.equal(value.pendingCount,0)
})
test('Secretary rejects mismatched result nonce, conflicting duplicate and orphan rows',()=>{
  assert.throws(()=>decodeMailbox(sheet([poc],[[...pocResult.slice(0,1),'wrong',...pocResult.slice(2)]])))
  assert.throws(()=>decodeMailbox(sheet([poc,[...poc.slice(0,3),'changed',...poc.slice(4)]],[pocResult])))
  assert.throws(()=>decodeMailbox(sheet([], [pocResult])))
})

test('Secretary refuses upstream redirects without following or returning private contents',async()=>{
  let calls=0
  const provider=async(_url,options)=>{
    calls++
    assert.equal(options.redirect,'manual')
    return new Response(null,{status:302,headers:{location:'https://example.invalid/redirect'}})
  }
  const res=await run(req('/v1/secretary/readiness'),provider)
  assert.equal(res.status,502)
  assert.deepEqual(await res.json(),{error:'Secretary readiness failed',stage:'google_credentials'})
  assert.equal(calls,3)
})
