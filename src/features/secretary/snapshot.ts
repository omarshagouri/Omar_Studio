export type RequestStatus='PENDING'|'PROCESSING'|'COMPLETED'|'FAILED'|'NEEDS_APPROVAL'|'REVIEW'
export type DotRequest={requestId:string;createdAt:string;prompt:string;status:RequestStatus;answer:string|null;processedAt:string|null;processor:'Dot'|null}
export type SecretarySnapshot={syncedAt:string;items:DotRequest[];pendingCount:number;historyLimited:boolean;remaining:number;maxOpen:number}
const statuses=new Set<RequestStatus>(['PENDING','PROCESSING','COMPLETED','FAILED','NEEDS_APPROVAL','REVIEW'])
const terminal=new Set<RequestStatus>(['COMPLETED','FAILED','NEEDS_APPROVAL'])
function record(v:unknown):Record<string,unknown>{
  if(!v||typeof v!=='object'||Array.isArray(v))throw Error('Invalid Secretary response.')
  return v as Record<string,unknown>
}
function text(v:unknown,max:number):string{
  if(typeof v!=='string'||!v.trim()||v.length>max)throw Error('Invalid Secretary text.')
  return v
}
function date(v:unknown):string{
  const s=text(v,40)
  if(!/^\d{4}-\d{2}-\d{2}T/.test(s)||!Number.isFinite(Date.parse(s)))throw Error('Invalid Secretary date.')
  return s
}
function integer(v:unknown,max:number):number{
  if(typeof v!=='number'||!Number.isInteger(v)||v<0||v>max)throw Error('Invalid Secretary count.')
  return v
}
export function decodeSecretarySnapshot(value:unknown):SecretarySnapshot{
  const v=record(value)
  if(!Array.isArray(v.items)||v.items.length>999||typeof v.historyLimited!=='boolean')throw Error('Invalid Secretary snapshot.')
  const ids=new Set<string>()
  const items=v.items.map(row=>{
    const r=record(row),requestId=text(r.requestId,84),status=r.status as RequestStatus
    if(!/^DOT-[a-z0-9-]{10,80}$/.test(requestId)||ids.has(requestId)||!statuses.has(status))throw Error('Invalid Secretary request.')
    ids.add(requestId)
    const done=terminal.has(status)
    if(done?r.processor!=='Dot'||r.answer===null||r.processedAt===null:r.processor!==null||r.answer!==null||r.processedAt!==null)throw Error('Invalid Secretary result.')
    return {requestId,createdAt:date(r.createdAt),prompt:text(r.prompt,3000),status,answer:done?text(r.answer,8000):null,processedAt:done?date(r.processedAt):null,processor:done?'Dot' as const:null}
  })
  const pendingCount=integer(v.pendingCount,999),maxOpen=integer(v.maxOpen,999)
  if(!maxOpen||pendingCount!==items.filter(i=>!terminal.has(i.status)).length)throw Error('Invalid pending count.')
  return {syncedAt:date(v.syncedAt),items,pendingCount,historyLimited:v.historyLimited,remaining:integer(v.remaining,999),maxOpen}
}
export const previewSecretary:SecretarySnapshot={syncedAt:'2026-01-01T09:00:00Z',pendingCount:1,historyLimited:false,remaining:997,maxOpen:20,items:[
  {requestId:'DOT-sample-pending',createdAt:'2026-01-01T09:00:00Z',prompt:'Help me plan my week.',status:'PENDING',answer:null,processedAt:null,processor:null},
  {requestId:'DOT-sample-completed',createdAt:'2026-01-01T08:00:00Z',prompt:'How should I prepare for an example appointment?',status:'COMPLETED',answer:'Reserve 20 minutes to prepare and allow 30 minutes for travel. This is fictional preview data.',processedAt:'2026-01-01T08:02:00Z',processor:'Dot'},
]}
