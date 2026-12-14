import test from 'node:test'
import assert from 'node:assert/strict'
import { handleRequest } from './service.mjs'
const env={STUDIO_ACCESS_TOKEN:'x'.repeat(32),SECRETARY_GOOGLE_CLIENT_ID:'client',SECRETARY_GOOGLE_CLIENT_SECRET:'client-secret',SECRETARY_GOOGLE_REFRESH_TOKEN:'refresh-secret',SECRETARY_GOOGLE_ACCOUNT:'test@example.invalid'}
const scopes=['calendar.events.readonly','gmail.metadata','tasks.readonly'].map(s=>'https://www.googleapis.com/auth/'+s).join(' ')
const request=(path='/v1/secretary/snapshot',method='GET',token=env.STUDIO_ACCESS_TOKEN)=>new Request('https://example.invalid'+path,{method,headers:{Authorization:'Bearer '+token}})
function mock({wrongAccount=false,wrongScopes=false,mailFail=false}={}){
  return async (input,options)=>{
    const u=new URL(input)
    assert.equal(options.redirect,'error')
    if(u.hostname==='oauth2.googleapis.com'){
      assert.equal(options.method,'POST');assert.equal(options.body.get('refresh_token'),'refresh-secret')
      return Response.json({access_token:'access-secret',scope:wrongScopes?scopes+' https://www.googleapis.com/auth/drive':scopes})
    }
    assert.equal(options.method,'GET');assert.equal(options.headers.Authorization,'Bearer access-secret')
    if(u.pathname.endsWith('/profile'))return Response.json({emailAddress:wrongAccount?'other@example.invalid':env.SECRETARY_GOOGLE_ACCOUNT})
    if(u.hostname==='www.googleapis.com'){
      assert.equal(u.pathname,'/calendar/v3/calendars/primary/events')
      assert.equal(u.searchParams.get('singleEvents'),'true')
      assert.ok(!u.searchParams.get('fields').includes('description'))
      return Response.json({defaultReminders:[{minutes:30}],items:[{id:'a',summary:'Example event',start:{dateTime:'2026-12-14T09:00:00Z'},end:{dateTime:'2026-12-14T10:00:00Z'},reminders:{useDefault:true},description:'private-body'},{id:'b',summary:'Example all day',start:{date:'2026-12-15'},end:{date:'2026-12-16'},reminders:{useDefault:false}}]})
    }
    if(u.hostname==='gmail.googleapis.com'){
      if(mailFail)return new Response('private provider error',{status:403})
      if(u.pathname.endsWith('/messages')){
        assert.deepEqual(u.searchParams.getAll('labelIds'),['INBOX','UNREAD']);assert.equal(u.searchParams.has('q'),false)
        return Response.json({messages:[{id:'m'}]})
      }
      assert.equal(u.searchParams.get('format'),'metadata')
      assert.deepEqual(u.searchParams.getAll('metadataHeaders'),['From','Subject'])
      return Response.json({id:'m',internalDate:'1797238800000',payload:{headers:[{name:'From',value:'Example sender'},{name:'Subject',value:'Example mail'}],body:{data:'private-body'}},snippet:'private-body'})
    }
    if(u.hostname==='tasks.googleapis.com'){
      if(u.pathname.endsWith('/users/@me/lists'))return Response.json({items:[{id:'l',title:'Example list'}]})
      assert.equal(u.searchParams.get('showCompleted'),'false')
      return Response.json({items:[{id:'t',title:'Example task',due:'2026-12-16T00:00:00.000Z',status:'needsAction',notes:'private-body'},{id:'done',title:'Completed',status:'completed'}]})
    }
    assert.fail('Unexpected provider')
  }
}
test('Secretary private routes reject anonymous and writes before upstream calls',async()=>{
  const never=()=>assert.fail('Unexpected access')
  for(const path of ['/v1/secretary/snapshot','/v1/secretary/readiness']){
    assert.equal((await handleRequest(request(path,'GET','wrong'),env,never)).status,401)
    assert.equal((await handleRequest(request(path,'POST'),env,never)).status,405)
  }
  assert.equal((await handleRequest(request(),{STUDIO_ACCESS_TOKEN:env.STUDIO_ACCESS_TOKEN},never)).status,503)
})
test('Secretary returns bounded read-only event, reminder, mail and task metadata',async()=>{
  const res=await handleRequest(request(),env,mock())
  assert.equal(res.status,200);assert.equal(res.headers.get('cache-control'),'private, no-store')
  assert.equal(res.headers.get('access-control-allow-origin'),null)
  const data=await res.json()
  assert.deepEqual(data.calendar.items[0].reminderMinutes,[30])
  assert.deepEqual(data.calendar.items[1].reminderMinutes,[])
  assert.equal(data.mail.items[0].subject,'Example mail')
  assert.equal(data.tasks.items.length,1);assert.equal(data.tasks.items[0].due,'2026-12-16')
  assert.ok(!/private-body|access-secret|refresh-secret|client-secret|example.invalid/.test(JSON.stringify(data)))
})
test('Secretary denies different account and broad OAuth grant',async()=>{
  for(const opt of [{wrongAccount:true},{wrongScopes:true}]){
    const res=await handleRequest(request(),env,mock(opt))
    assert.equal(res.status,403)
  }
})
test('Secretary distinguishes failed source and empty, readiness reports only booleans',async()=>{
  const res=await handleRequest(request(),env,mock({mailFail:true}))
  const data=await res.json();assert.equal(data.mail.status,'unavailable');assert.equal(data.calendar.status,'ok')
  const ready=await handleRequest(request('/v1/secretary/readiness'),env,mock())
  assert.deepEqual(await ready.json(),{calendar:true,mail:true,tasks:true})
  const partial=await handleRequest(request('/v1/secretary/readiness'),env,mock({mailFail:true}))
  assert.equal(partial.status,502);assert.deepEqual(await partial.json(),{calendar:true,mail:false,tasks:true})
})
