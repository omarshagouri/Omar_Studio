import { operatorReadinessAudience, verifyDashboardIdentity } from './dashboard-identity.mjs'

const endpoint = 'https://studio.ampcorex.com/api/w/ampcorex/jobs/run_wait_result/p/f/ampcorex/operator_mobile_read'
const paths = new Set([
  ...['1_Research_Agent','2_Script_Agent','3_Record_Agent','4_Metadata_Agent','5_Thumbnail_Agent','6_Visual_Agent','7_Render_Agent','8_Assembly_Agent'].map(x=>'f/ampcorex/Short_Form/'+x),
  ...['research','script','voice','metadata','thumbnail','visual','render','assembly'].map(x=>'f/ampcorex/Long_form/'+x),
])
const stages = ['Scored','Scripted','Recorded','Metadata','Thumbnail','Visualized','Rendered','Covered']
const str = (x,n=240) => typeof x==='string' ? x.slice(0,n) : ''
const id = x => typeof x==='string' && /^[A-Za-z0-9_-]{1,200}$/.test(x) ? x : ''
const number = x => typeof x==='number' && Number.isFinite(x) && x>=0 ? x : null
const date = x => typeof x==='string' && Number.isFinite(Date.parse(x)) ? new Date(x).toISOString() : null
const arr = (x,max) => { if(!Array.isArray(x)||x.length>max)throw Error('Invalid list');return x }
const check = x => { if(!x)throw Error('Invalid operator response') }
const jobStatuses = new Set(['Success','Failed','Running','Queued','Canceled','Unknown'])
const schedulePath = x => typeof x==='string' && /^(?:u\/omarshagouri\/|f\/ampcorex\/)[A-Za-z0-9_/-]{1,160}$/.test(x)&&!x.includes('//') ? x : ''
const model = x => typeof x==='string' && /^(?:[A-Za-z0-9_.@-]{1,100}|Runtime-configured \/ unresolved|No AI model declared)$/.test(x) ? x : ''
function snapshot(x) {
  check(x?.schema===1&&x.workspace==='ampcorex'&&date(x.asOf))
  const agents=arr(x.agents,100).filter(a=>paths.has(a?.path)).map(a=>({
    path:a.path,summary:str(a.summary,160),language:str(a.language,32),hash:id(a.hash),
    version:/^v\d+\.\d+(?:\.\d+)?$/i.test(a.version??'')?a.version:null,
    model:model(a.model),provider:str(a.provider,160),criteria:arr(a.criteria??[],30).map(id).filter(Boolean),
    sharedCriteria:a.sharedCriteria===true,notUsed:a.notUsed===true||a.path.endsWith('/Long_form/research')||a.path.endsWith('/Long_form/visual'),
  }))
  const runs=arr(x.runs,200).filter(r=>paths.has(r?.path)&&id(r.id)&&['script','flow'].includes(r.kind)).map(r=>({
    id:r.id,path:r.path,status:jobStatuses.has(r.status)?r.status:'Unknown',
    created:date(r.created),started:date(r.started),scheduled:date(r.scheduled),duration:number(r.duration),schedule:schedulePath(r.schedule),
  }))
  const schedules=arr(x.schedules,100).filter(s=>paths.has(s?.script)&&schedulePath(s.path)&&typeof s.enabled==='boolean').map(s=>({
    path:s.path,script:s.script,enabled:s.enabled,cron:str(s.cron,120),timezone:str(s.timezone,80),
  }))
  check(Array.isArray(x.pipelines)&&x.pipelines.length===2)
  const pipelines=x.pipelines.map((p,i)=>{
    if(p===null)return null
    const format=i===0?'SF':'LF'
    check(p?.format===format&&id(p.id))
    return {format,id:p.id,warnings:arr(p.warnings??[],200).map(w=>str(w,240)),videos:arr(p.videos,10000).map(v=>{
      check(v&&v.format===format&&typeof v.id==='string'&&v.id.length<=120&&stages.includes(v.stage))
      return {format,id:v.id,title:str(v.title,300),stage:v.stage,status:str(v.status,100),date:str(v.date,80),
        cost:number(v.cost),folder:id(v.folder),file:id(v.file),visual:id(v.visual),next:str(v.next,80),
        history:arr(v.history,100).filter(h=>stages.includes(h?.stage)&&Number.isInteger(h.row)&&h.row>=2).map(h=>({stage:h.stage,status:str(h.status,100),row:h.row,cost:number(h.cost)})),
      }
    })}
  })
  // Never forward upstream exception details or arbitrary job args/results/source.
  const errors=Object.keys(x.errors??{}).filter(k=>['agents','schedules','runs','queue','flows','google','pipeline:SF','pipeline:LF'].includes(k)||k.startsWith('agent:')&&paths.has(k.slice(6)))
  return {schema:1,asOf:date(x.asOf),agents,runs,schedules,pipelines,errors,links:[{title:'Migration amendment',id:'17LJL5uEaDtpmxCNkbgXJ-uQDkFFQcw_5XjS17APJGpE'},{title:'Progress / recovery evidence',id:'1wdpUhGVDwI7UKfkl3RG5g-m4x9YwYBNTeoTgVdbBbJc'}]}
}
function health(x) {
  const h=x?.health
  check(x?.schema===1&&h&&date(h.asOf)&&h.workers)
  const metric=m=>m&&number(m.percent)!==null&&m.percent<=100?{used:number(m.used),total:number(m.total),available:number(m.available),percent:m.percent}:null
  const cpu=number(h.cpu)
  return {schema:1,health:{asOf:date(h.asOf),cpu:cpu!==null&&cpu<=100?cpu:null,ram:metric(h.ram),disk:metric(h.disk),uptime:number(h.uptime),
    scope:'Worker-visible Linux kernel / root overlay filesystem',responding:h.workers.responding===true,
    services:arr(h.services,10).filter(s=>['Windmill script API','Windmill queue API'].includes(s?.name)).map(s=>({name:s.name,ok:s.ok===true})),
    warnings:arr(h.warnings,30).map(w=>({level:w.level==='critical'?'critical':'warning',message:str(w.message,200)})),
    backupVerified:h.backup?.verifiedCurrent===true,
  }}
}
export async function operator(request,authorized,env,provider,readiness=false) {
  const reply=(body,status=200)=>Response.json(body,{status,headers:{'cache-control':'private, no-store','x-content-type-options':'nosniff'}})
  if(!authorized&&readiness&&request.method==='GET'){
    authorized=await verifyDashboardIdentity(request.headers.get('authorization')?.match(/^Bearer ([^ ]+)$/)?.[1],provider,{},operatorReadinessAudience)
  }
  if(!authorized)return reply({error:'Unauthorized'},401)
  if(request.method!=='GET')return reply({error:'Method not allowed'},405)
  const u=new URL(request.url)
  const section=u.searchParams.get('section')??'snapshot'
  if(!['snapshot','health'].includes(section)||[...u.searchParams.keys()].some(k=>k!=='section')||u.searchParams.getAll('section').length>1)return reply({error:'Invalid section'},400)
  if(!env.WM_TOKEN)return reply({error:'Operator source unavailable'},503)
  const get=async s=>{
    const r=await provider(endpoint,{method:'POST',headers:{Authorization:'Bearer '+env.WM_TOKEN,'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify({section:s}),redirect:'manual',signal:AbortSignal.timeout(24000)})
    check(r.ok)
    const raw=await r.json()
    return s==='snapshot'?snapshot(raw):health(raw)
  }
  try {
    if(readiness){
      const [s,h]=await Promise.all([get('snapshot'),get('health')])
      return reply({schema:1,pipelines:s.pipelines.filter(Boolean).length,agents:s.agents.length,runsAvailable:!s.errors.includes('runs'),schedulesAvailable:!s.errors.includes('schedules'),errors:s.errors.length,workerResponding:h.health.responding})
    }
    return reply(await get(section))
  }catch{return reply({error:'Operator data unavailable'},502)}
}
