import { createHash } from 'node:crypto'
import { verifyDashboardIdentity, secretaryReadinessAudience } from './dashboard-identity.mjs'

const requestsHeader=['request_id','created_at_utc','type','prompt','nonce','approval_scope','status','source','schema_version']
const resultsHeader=['request_id','nonce','processed_at_utc','processor','status','answer','departure_local','preparation_local','schema_version']
const statuses=new Set(['PENDING','PROCESSING','COMPLETED','FAILED','NEEDS_APPROVAL'])
const terminal=new Set(['COMPLETED','FAILED','NEEDS_APPROVAL'])
const maxRows=1000
const maxOpen=20
const historyLimit=50
const requestPattern=/^DOT-[a-z0-9-]{10,80}$/
const noncePattern=/^[a-f0-9]{32}$/
const timestamp=s=>typeof s==='string' && /^\d{4}-\d{2}-\d{2}T/.test(s) && Number.isFinite(Date.parse(s))
const text=(s,n)=>typeof s==='string' && s.trim().length>0 && s.length<=n
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
const validPoc=id=>id==='DOT-POC-001'
const issue=(status,message)=>Object.assign(Error(message),{status})
const response=(value,status=200)=>Response.json(value,{status,headers:{'cache-control':'private, no-store','x-content-type-options':'nosniff'}})
function requireCondition(condition){if(!condition)throw issue(502,'Secretary mailbox is unavailable or its structure needs attention.')}
function validateRows(value,header){
  requireCondition(Array.isArray(value)&&value.length>=1&&value.length<=maxRows&&equal(value[0],header))
  const rows=value.slice(1).filter(r=>Array.isArray(r)&&r.some(v=>v!==''&&v!=null))
  requireCondition(rows.every(r=>r.length<=9&&r.every(v=>typeof v==='string')))
  return rows.map(r=>Array.from({length:9},(_,i)=>r[i]??''))
}
export function decodeMailbox(data){
  requireCondition(Array.isArray(data?.valueRanges)&&data.valueRanges.length===2)
  const requestRows=validateRows(data.valueRanges[0].values,requestsHeader)
  const resultRows=validateRows(data.valueRanges[1].values,resultsHeader)
  const requests=new Map(),results=new Map()
  for(const r of requestRows){
    const [id,createdAt,type,prompt,nonce,scope,status,source,version]=r
    const poc=validPoc(id)
    requireCondition((poc||requestPattern.test(id))&&timestamp(createdAt)&&text(prompt,3000)&&statuses.has(status)&&version==='1'&&
      (poc?type==='synthetic_planning'&&scope==='calculate_only'&&source==='chatgpt_poc'&&text(nonce,100):
        type==='advisory'&&scope==='advice_only'&&source==='omar_studio'&&noncePattern.test(nonce)))
    const previous=requests.get(id)
    // Sheets is append-only. Identical retried rows can occur across server isolates.
    // Retain the oldest timestamp; fail closed for conflicting payloads or statuses.
    if(previous){
      requireCondition(equal(previous.slice(2),r.slice(2)))
      if(createdAt<previous[1])requests.set(id,r)
    }else requests.set(id,r)
  }
  for(const r of resultRows){
    const [id,nonce,processedAt,processor,status,answer,,,version]=r
    const request=requests.get(id)
    requireCondition(request&&nonce===request[4]&&timestamp(processedAt)&&processor==='Dot'&&terminal.has(status)&&text(answer,8000)&&version==='1')
    if(results.has(id))requireCondition(equal(results.get(id),r))
    else results.set(id,r)
  }
  const items=[...requests.values()].map(r=>{
    const result=results.get(r[0])
    const consistent=terminal.has(r[6])&&result?.[4]===r[6]
    const status=terminal.has(r[6])&&!consistent?'REVIEW':result&&!consistent?'REVIEW':r[6]
    return {requestId:r[0],createdAt:r[1],prompt:r[3],status,answer:consistent?result[5]:null,processedAt:consistent?result[2]:null,processor:consistent?result[3]:null}
  }).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)||a.requestId.localeCompare(b.requestId))
  return {requests,results,requestRows:requestRows.length,resultRows:resultRows.length,items}
}
function snapshot(box){
  const all=box.items.filter(i=>!validPoc(i.requestId))
  const open=all.filter(i=>!terminal.has(i.status))
  const finished=all.filter(i=>terminal.has(i.status))
  const items=[...open,...finished.slice(0,historyLimit)].sort((a,b)=>b.createdAt.localeCompare(a.createdAt))
  return {syncedAt:new Date().toISOString(),items,pendingCount:open.length,historyLimited:finished.length>historyLimit,
    remaining:Math.max(0,maxRows-1-Math.max(box.requestRows,box.resultRows)),maxOpen}
}
// A fingerprint pins both the approved Google owner and the high-entropy mailbox ID.
// The public repository contains neither identifier. A similarly named file cannot be substituted.
const mailboxPin='c11ed6c6c161ffeef3fd69e186a6b69097450887a4d73f5a46a2f778f4317e0c'
const mailboxName='Omar Studio — Secretary Bridge (PoC)'
const stages=new Set(['google_credentials','google_refresh','owner_identity','mailbox_lookup','owner_acl','mailbox_read','mailbox_schema','fixture_check','mailbox_append','request_validation'])
export async function fingerprint(owner,id){
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(owner.toLowerCase()+'\n'+id))
  return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('')
}
async function connect(env,provider,signal,setStage,expectedPin){
  setStage('google_credentials')
  requireCondition(typeof env.WM_TOKEN==='string'&&env.WM_TOKEN.length>0)
  async function read(url,options={}){
    // Older Workers compatibility dates reject redirect: 'error' before issuing a request.
    // Match the working pipeline transport: manual redirects, then reject non-2xx.
    const r=await provider(url,{...options,redirect:'manual',signal})
    if(!r.ok)throw Object.assign(issue(502,'Secretary mailbox could not be reached. Retry or check the private connection.'),{upstream:r.status})
    return r.json()
  }
  const path='https://studio.ampcorex.com/api/w/ampcorex/variables/get_value/f/ampcorex/config/credentials/studio_google_'
  const fields=['client_id','client_secret','refresh_token']
  const credentials=await Promise.all(fields.map(name=>read(path+name,{headers:{Authorization:'Bearer '+env.WM_TOKEN}})))
  requireCondition(credentials.every(v=>typeof v==='string'&&v.length>0))
  setStage('google_refresh')
  const grant=await read('https://oauth2.googleapis.com/token',{method:'POST',body:new URLSearchParams([...fields.map((n,i)=>[n,credentials[i]]),['grant_type','refresh_token']])})
  requireCondition(typeof grant.access_token==='string'&&grant.access_token.length>0)
  const headers={Authorization:'Bearer '+grant.access_token,Accept:'application/json'}
  setStage('owner_identity')
  const about=await read('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)',{headers})
  const owner=about.user?.emailAddress?.toLowerCase()
  requireCondition(typeof owner==='string'&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(owner))
  setStage('mailbox_lookup')
  const lookup=new URL('https://www.googleapis.com/drive/v3/files')
  lookup.searchParams.set('q',"name = '"+mailboxName+"' and 'me' in owners and trashed = false and mimeType = 'application/vnd.google-apps.spreadsheet'")
  lookup.searchParams.set('fields','nextPageToken,files(id)')
  lookup.searchParams.set('pageSize','10')
  const candidates=await read(lookup,{headers})
  requireCondition(!candidates.nextPageToken&&Array.isArray(candidates.files)&&candidates.files.length>0&&candidates.files.length<=10)
  const matches=[]
  for(const candidate of candidates.files){
    if(typeof candidate.id==='string'&&/^[\w-]{20,120}$/.test(candidate.id)&&await fingerprint(owner,candidate.id)===expectedPin)matches.push(candidate.id)
  }
  requireCondition(matches.length===1)
  const sheetId=matches[0]
  setStage('owner_acl')
  const fileURL='https://www.googleapis.com/drive/v3/files/'+encodeURIComponent(sheetId)+'?fields=id,mimeType,shared,owners(emailAddress),capabilities(canEdit),permissions(type,role,emailAddress),trashed'
  const file=await read(fileURL,{headers})
  requireCondition(file.id===sheetId&&file.mimeType==='application/vnd.google-apps.spreadsheet'&&file.trashed===false&&file.shared===false&&file.capabilities?.canEdit===true&&
    file.owners?.length===1&&file.owners[0].emailAddress?.toLowerCase()===owner&&file.permissions?.length===1&&file.permissions[0].type==='user'&&file.permissions[0].role==='owner'&&file.permissions[0].emailAddress?.toLowerCase()===owner)
  const root='https://sheets.googleapis.com/v4/spreadsheets/'+encodeURIComponent(sheetId)
  const valuesURL=new URL(root+'/values:batchGet')
  valuesURL.searchParams.append('ranges','Requests!A1:I'+maxRows)
  valuesURL.searchParams.append('ranges','Results!A1:I'+maxRows)
  valuesURL.searchParams.set('valueRenderOption','UNFORMATTED_VALUE')
  async function load(){
    setStage('mailbox_read')
    const value=await read(valuesURL,{headers})
    setStage('mailbox_schema')
    requireCondition(value.spreadsheetId===sheetId&&value.valueRanges?.[0]?.range?.startsWith('Requests!')&&value.valueRanges?.[1]?.range?.startsWith('Results!'))
    return decodeMailbox(value)
  }
  async function append(row){
    setStage('mailbox_append')
    const url=new URL(root+'/values/'+encodeURIComponent('Requests!A1:I'+maxRows)+':append')
    url.searchParams.set('valueInputOption','RAW')
    url.searchParams.set('insertDataOption','OVERWRITE')
    const r=await read(url,{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({majorDimension:'ROWS',values:[row]})})
    requireCondition(r.spreadsheetId===sheetId&&r.updates?.updatedRows===1)
  }
  return {load,append}
}
export async function secretary(request,authorized,env,provider,readiness=false,readBody,expectedPin=mailboxPin){
  if(readiness&&!authorized&&request.method==='GET'){
    const token=request.headers.get('authorization')?.match(/^Bearer ([^ ]+)$/)?.[1]
    authorized=await verifyDashboardIdentity(token,provider,{},secretaryReadinessAudience)
  }
  if(!authorized)return response({error:'Unauthorized'},401)
  if(request.method!=='GET'&&(readiness||request.method!=='POST'))return response({error:'Method not allowed'},405)
  let input
  if(request.method==='POST'){
    try{
      if(request.headers.get('content-type')?.split(';')[0]!=='application/json')return response({error:'Expected JSON'},415)
      input=JSON.parse((await readBody(request,8192)).toString('utf8'))
      if(!input||Object.keys(input).length!==2||typeof input.requestId!=='string'||!requestPattern.test(input.requestId)||!text(input.prompt,3000)||input.prompt!==input.prompt.trim())return response({error:'Enter a valid request of up to 3,000 characters.'},400)
    }catch(error){return response({error:'Invalid or oversized request.'},error?.status===413?413:400)}
  }
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),22000)
  let stage='google_credentials'
  const setStage=value=>{stage=value}
  try{
    const bridge=await connect(env,provider,controller.signal,setStage,expectedPin)
    let box=await bridge.load()
    if(readiness){
      const fixture=box.items.find(i=>validPoc(i.requestId))
      const verified=fixture?.status==='COMPLETED'&&fixture.processor==='Dot'
      if(!verified)return response({error:'Secretary readiness failed',stage:'fixture_check'},502)
      return response({ownerPrivate:true,mailboxReadable:true,fixtureVerified:true})
    }
    if(request.method==='POST'){
      const {requestId,prompt}=input
      const previous=box.requests.get(requestId)
      if(previous){
        if(previous[3]!==prompt||previous[7]!=='omar_studio')return response({error:'Request identifier already used. Refresh before submitting.'},409)
      }else{
        const current=snapshot(box)
        if(current.pendingCount>=maxOpen)return response({error:'Too many open requests. Complete or review the existing queue first.'},409)
        if(current.remaining<=0)return response({error:'Secretary mailbox is full. Archive reviewed history before adding requests.'},409)
        const nonce=createHash('sha256').update(requestId+'\n'+prompt).digest('hex').slice(0,32)
        await bridge.append([requestId,new Date().toISOString(),'advisory',prompt,nonce,'advice_only','PENDING','omar_studio','1'])
        box=await bridge.load()
        requireCondition(box.requests.get(requestId)?.[3]===prompt&&box.requests.get(requestId)?.[4]===nonce)
      }
      return response({accepted:requestId,snapshot:snapshot(box)})
    }
    return response(snapshot(box))
  }catch(error){
    if(readiness)return response({error:'Secretary readiness failed',stage:stages.has(stage)?stage:'internal',...(Number.isInteger(error?.upstream)&&error.upstream>=400&&error.upstream<=599?{upstream:error.upstream}:{})},502)
    return response({error:error?.status===502?error.message:'Secretary mailbox could not be verified. Refresh before retrying.'},502)
  }finally{clearTimeout(timer);controller.abort()}
}
