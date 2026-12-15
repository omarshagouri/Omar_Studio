export type Format = 'SF' | 'LF'
export type FormatFilter = Format | 'All'
export type Agent = {path:string;summary:string;language:string;hash:string;version:string|null;model:string;provider:string;criteria:string[];sharedCriteria:boolean;notUsed:boolean}
export type Run = {id:string;path:string;status:string;created:string|null;started:string|null;scheduled:string|null;duration:number|null;schedule:string}
export type Schedule = {path:string;script:string;enabled:boolean;cron:string;timezone:string}
export type Video = {format:Format;id:string;title:string;stage:string;status:string;date:string;cost:number|null;folder:string;file:string;visual:string;next:string;history:{stage:string;status:string;row:number;cost:number|null}[]}
export type Pipeline = {format:Format;id:string;warnings:string[];videos:Video[]}
export type Snapshot = {schema:1;asOf:string;agents:Agent[];runs:Run[];schedules:Schedule[];pipelines:(Pipeline|null)[];errors:string[];links:{title:string;id:string}[]}
type Metric = {used:number|null;total:number|null;available:number|null;percent:number}
export type Health = {asOf:string;cpu:number|null;ram:Metric|null;disk:Metric|null;uptime:number|null;scope:string;responding:boolean;services:{name:string;ok:boolean}[];warnings:{level:string;message:string}[];backupVerified:boolean}
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v)
const list=(v:unknown,max:number):v is unknown[]=>Array.isArray(v)&&v.length<=max
const validDate=(v:unknown)=>typeof v==='string'&&Number.isFinite(Date.parse(v))
const strings=(v:unknown,keys:string[])=>record(v)&&keys.every(k=>typeof v[k]==='string')
const finite=(v:unknown)=>v===null||typeof v==='number'&&Number.isFinite(v)&&v>=0
export function decodeOperator(v:unknown):Snapshot{
 if(!record(v)||v.schema!==1||!validDate(v.asOf)||!list(v.agents,100)||!list(v.runs,200)||!list(v.schedules,100)||!list(v.pipelines,2)||v.pipelines.length!==2||!list(v.errors,100)||!v.errors.every(x=>typeof x==='string'))throw Error('Invalid operator snapshot')
 if(!v.agents.every(a=>strings(a,['path','summary','language','hash','model','provider'])&&record(a)&&list(a.criteria,30)&&a.criteria.every(x=>typeof x==='string')&&typeof a.notUsed==='boolean'&&typeof a.sharedCriteria==='boolean'&&(a.version===null||typeof a.version==='string')))throw Error('Invalid agent details')
 if(!v.runs.every(r=>strings(r,['id','path','status','schedule'])&&record(r)&&finite(r.duration)&&['created','started','scheduled'].every(k=>r[k]===null||validDate(r[k]))))throw Error('Invalid run details')
 if(!v.schedules.every(s=>strings(s,['path','script','cron','timezone'])&&record(s)&&typeof s.enabled==='boolean'))throw Error('Invalid schedules')
 if(!v.pipelines.every((p,i)=>p===null||record(p)&&p.format===(i===0?'SF':'LF')&&typeof p.id==='string'&&list(p.warnings,200)&&p.warnings.every(w=>typeof w==='string')&&list(p.videos,10000)&&p.videos.every(x=>strings(x,['id','title','stage','status','date','folder','file','visual','next'])&&record(x)&&x.format===p.format&&finite(x.cost)&&list(x.history,100)&&x.history.every(h=>strings(h,['stage','status'])&&record(h)&&typeof h.row==='number'&&finite(h.cost)))))throw Error('Invalid video records')
 if(!list(v.links,10)||!v.links.every(x=>strings(x,['title','id'])))throw Error('Invalid configuration links')
 return v as unknown as Snapshot
}
export function decodeHealth(v:unknown):Health{
 if(!record(v)||v.schema!==1||!record(v.health))throw Error('Invalid health response')
 const h=v.health
 const metric=(x:unknown)=>x===null||record(x)&&typeof x.percent==='number'&&x.percent>=0&&x.percent<=100&&finite(x.used)&&finite(x.total)&&finite(x.available)
 if(!validDate(h.asOf)||!finite(h.cpu)||!finite(h.uptime)||!metric(h.ram)||!metric(h.disk)||typeof h.scope!=='string'||typeof h.responding!=='boolean'||typeof h.backupVerified!=='boolean'||!list(h.services,10)||!h.services.every(s=>strings(s,['name'])&&record(s)&&typeof s.ok==='boolean')||!list(h.warnings,30)||!h.warnings.every(w=>strings(w,['level','message'])))throw Error('Invalid health data')
 return h as unknown as Health
}
export const formatOf=(path:string):Format=>path.includes('/Long_form/')?'LF':'SF'
export const label=(path:string)=>path.split('/').pop()?.replace(/_/g,' ')||'Unknown'
export const matchesFormat=(format:FormatFilter,path:string)=>format==='All'||format===formatOf(path)
export function costSummary(videos:Video[]){
 const costs=videos.flatMap(v=>typeof v.cost==='number'&&Number.isFinite(v.cost)&&v.cost>=0?[v.cost]:[])
 const total=costs.length?costs.reduce((a,b)=>a+b,0):null
 return {count:videos.length,known:costs.length,unknown:videos.length-costs.length,total,average:total===null?null:total/costs.length}
}
export const money=(v:number|null,places=3)=>v===null?'Unknown':'$'+v.toFixed(places)
export const stages=['Scored','Scripted','Recorded','Metadata','Thumbnail','Visualized','Rendered','Covered'] as const
export const when=(v:string|null)=>v?new Date(v).toLocaleString('en-GB',{timeZone:'Europe/Oslo',dateStyle:'short',timeStyle:'short'}):'—'
export const validId=(s:string)=>/^[A-Za-z0-9_-]{1,200}$/.test(s)
export const windmill='https://studio.ampcorex.com'
export const dashboard=windmill+'/apps_raw/get/f/ampcorex/operator_dashboard?workspace=ampcorex'
export const nativeScript=(p:string)=>windmill+'/scripts/get/'+p+'?workspace=ampcorex'
export const nativeRun=(id:string)=>windmill+'/run/'+id+'?workspace=ampcorex'
