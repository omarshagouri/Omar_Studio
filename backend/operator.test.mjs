import test from 'node:test'
import assert from 'node:assert/strict'
import {handleRequest} from './service.mjs'
const env={STUDIO_ACCESS_TOKEN:'owner-test-token-0123456789abcdef0123456789',WM_TOKEN:'provider-token'}
const url='https://example.invalid/v1/ampcorex/operator'
const req=(query='',method='GET',token='owner-test-token-0123456789abcdef0123456789')=>new Request(url+query,{method,headers:{Authorization:'Bearer '+token}})
const path='f/ampcorex/Short_Form/1_Research_Agent'
const asOf='2026-12-15T12:00:00Z'
const data={schema:1,workspace:'ampcorex',asOf,agents:[{path,summary:'Research',version:'V1.2',hash:'abc',model:'gemini-test',provider:'Google Gemini',criteria:['doc1'],sharedCriteria:false,notUsed:false,content:'secret-source'}],runs:[{id:'job1',path,kind:'script',status:'Success',created:asOf,duration:1500,args:{secret:'hidden'}}],schedules:[{path:'u/omarshagouri/test',script:path,enabled:false,cron:'0 0 8 * * *',timezone:'Europe/Oslo',args:'hidden'}],pipelines:[{format:'SF',id:'sheet1',warnings:[],videos:[{format:'SF',id:'AX-001-SF',title:'Example',stage:'Scored',status:'Wait',cost:null,history:[{stage:'Scored',row:2,status:'Wait',cost:null}]}]},{format:'LF',id:'sheet2',warnings:[],videos:[]}],errors:{}}
const h={schema:1,health:{asOf,cpu:2,ram:{used:5,total:10,available:5,percent:50},disk:null,uptime:500,workers:{responding:true},services:[{name:'Windmill script API',ok:true}],warnings:[],backup:{verifiedCurrent:null}}}
test('operator rejects anonymous, write methods and arbitrary selectors before upstream',async()=>{
 const never=()=>assert.fail('unexpected upstream')
 assert.equal((await handleRequest(req('','GET','wrong'),env,never)).status,401)
 assert.equal((await handleRequest(req('','POST'),env,never)).status,405)
 assert.equal((await handleRequest(req('?section=run'),env,never)).status,400)
 assert.equal((await handleRequest(req('?section=health&section=snapshot'),env,never)).status,400)
})
test('operator fixed read-only adapter, projected metadata and unknown cost',async()=>{
 const r=await handleRequest(req(),env,async(u,o)=>{
 assert.equal(u,'https://studio.ampcorex.com/api/w/ampcorex/jobs/run_wait_result/p/u/omarshagouri/ampcorex_operator_mobile_read')
 assert.equal(o.method,'POST');assert.equal(o.redirect,'manual');assert.equal(o.headers.Authorization,'Bearer provider-token')
 assert.deepEqual(JSON.parse(o.body),{section:'snapshot'});return Response.json(data)
 })
 assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'private, no-store');assert.equal(r.headers.get('access-control-allow-origin'),null)
 const j=await r.json();assert.equal(j.agents.length,1);assert.equal(j.pipelines[0].videos[0].cost,null)
 assert.ok(!/secret-source|hidden|provider-token/.test(JSON.stringify(j)))
})
test('operator health scope and partial data remain explicit',async()=>{
 const r=await handleRequest(req('?section=health'),env,async()=>Response.json(h))
 const j=await r.json();assert.equal(j.health.cpu,2);assert.equal(j.health.disk,null);assert.equal(j.health.backupVerified,false)
 assert.match(j.health.scope,/Worker-visible/)
 const unavailable=await handleRequest(req(),env,async()=>Response.json({error:'provider-secret'}))
 assert.equal(unavailable.status,502);assert.ok(!(await unavailable.text()).includes('provider-secret'))
})
