import {useMemo,useState,type ReactNode} from 'react'
import {Image,Linking,Pressable,RefreshControl,ScrollView,StyleSheet,Text,TextInput,View,useWindowDimensions} from 'react-native'
import Ionicons from '@expo/vector-icons/Ionicons'
import {LocalPlanner} from './LocalPlanner'
import {useOperatorDashboard} from './useOperatorDashboard'
import {costSummary,dashboard,formatOf,label,matchesFormat,money,nativeRun,nativeScript,stages,validId,when,windmill,type Agent,type FormatFilter,type Health,type Run,type Schedule,type Video} from './operator'
import {operatorLogo} from './operatorLogo'

const C={bg:'#0A1628',panel:'#142440',border:'#24375A',text:'#FFFFFF',muted:'#A9BDD2',teal:'#00D4AA',warn:'#FFC08B',red:'#FF9B9B',inset:'#101F36'}
const tabs=['Overview','Agents','Runs','Schedules','Costs','Configuration'] as const
type Tab=typeof tabs[number]
const formats=['All','Short-form','Long-form'] as const
type FormatChoice=typeof formats[number]
const formatMap:Record<FormatChoice,FormatFilter>={All:'All','Short-form':'SF','Long-form':'LF'}
const PAGE=20
function Heading({children}:{children:ReactNode}){return <Text accessibilityRole="header" style={s.heading}>{children}</Text>}
function Copy({children,muted=false}:{children:ReactNode;muted?:boolean}){return <Text style={[s.copy,muted&&s.muted]}>{children}</Text>}
function Panel({children}:{children:ReactNode}){return <View style={s.panel}>{children}</View>}
function Pill({value}:{value:string}){
 const tone=/fail|not good|critical|unavailable/i.test(value)?C.red:/success|published|done|enabled|available|responding/i.test(value)?C.teal:/queued|wait|not used|unknown|not verified|disabled/i.test(value)?C.warn:C.muted
 return <Text style={[s.pill,{color:tone,borderColor:tone}]}>{value||'Unknown'}</Text>
}
function Action({title,onPress,disabled=false}:{title:string;onPress:()=>void;disabled?:boolean}){return <Pressable accessibilityRole="button" accessibilityState={{disabled}} disabled={disabled} onPress={onPress} style={({pressed})=>[s.action,{opacity:disabled?.45:pressed?.7:1}]}><Text style={s.actionText}>{title}</Text></Pressable>}
function Options<T extends string>({items,value,onChange,name}:{items:readonly T[];value:T;onChange:(v:T)=>void;name:string}){return <View accessibilityRole="radiogroup" accessibilityLabel={name} style={s.wrap}>{items.map(x=><Pressable key={x} accessibilityRole="radio" accessibilityState={{checked:x===value}} onPress={()=>onChange(x)} style={[s.option,x===value&&s.selected]}><Text style={[s.optionText,x===value&&s.accent]}>{x}</Text></Pressable>)}</View>}
function Metric({name,value}:{name:string;value:string}){return <View style={s.metric}><Text style={s.muted}>{name}</Text><Text style={s.metricValue}>{value}</Text></View>}
function Search({value,onChange,placeholder}:{value:string;onChange:(v:string)=>void;placeholder:string}){return <TextInput accessibilityLabel={placeholder} value={value} onChangeText={onChange} placeholder={placeholder} placeholderTextColor={C.muted} autoCorrect={false} autoCapitalize="none" style={s.input}/>}
function Expand({title,subtitle,badge,children}:{title:string;subtitle:string;badge:string;children:ReactNode}){const [expanded,setExpanded]=useState(false);return <View style={s.item}><Pressable accessibilityRole="button" accessibilityState={{expanded}} onPress={()=>setExpanded(v=>!v)} style={s.itemButton}><View style={s.flex}><Text style={s.itemTitle}>{title}</Text><Text style={s.muted}>{subtitle}</Text></View><Pill value={badge}/><Ionicons name={expanded?'chevron-up':'chevron-down'} size={16} color={C.muted} accessible={false}/></Pressable>{expanded&&<View style={s.detail}>{children}</View>}</View>}
function VideoRow({v,open,preview}:{v:Video;open:(url:string)=>void;preview:boolean}){return <Expand title={v.id+' · '+(v.title||'Untitled')} subtitle={v.stage+' · '+money(v.cost,6)} badge={v.status}>
 <Copy muted>{v.date||'Date not recorded'}{v.next?' · Next: '+v.next:''}</Copy>
 {v.history.map((h,i)=><View key={h.stage+':'+i} style={s.line}><Copy>{h.stage}</Copy><Text style={s.muted}>{h.status||'Unknown'}</Text></View>)}
 {!preview&&<View style={s.wrap}>{validId(v.folder)&&<Action title="Folder ↗" onPress={()=>open('https://drive.google.com/drive/folders/'+v.folder)}/ >}{validId(v.visual)&&<Action title="Workbook ↗" onPress={()=>open('https://docs.google.com/spreadsheets/d/'+v.visual+'/edit')}/ >}{v.stage==='Covered'&&validId(v.file)&&<Action title="Final file ↗" onPress={()=>open('https://drive.google.com/file/d/'+v.file+'/view')}/ >}</View>}
 </Expand>}
function AgentRow({a,run,open,preview}:{a:Agent;run:Run|undefined;open:(url:string)=>void;preview:boolean}){return <Expand title={formatOf(a.path)+' · '+(a.summary||label(a.path))} subtitle={(a.version??'Version not declared')+' · '+(a.model||'Model unresolved')} badge={a.notUsed?'Not used':run?.status??'No recent result'}>
 <Copy>Deployed hash: {a.hash||'Unavailable'}</Copy><Copy>Provider: {a.provider||'Unavailable'}</Copy><Copy muted>Language: {a.language||'Unknown'} · {run?when(run.created):'No observed run'}</Copy>
 {!preview&&<View style={s.wrap}>{a.criteria.filter(validId).map((id,i)=><Action key={id} title={'Criteria '+(i+1)+' ↗'} onPress={()=>open('https://docs.google.com/document/d/'+id+'/edit')}/>)}{a.sharedCriteria&&<Action title="Shared criteria ↗" onPress={()=>open(windmill+'/resources?workspace=ampcorex#/resource/f/ampcorex/config/criteria')}/> }<Action title="Inspect in Windmill ↗" onPress={()=>open(nativeScript(a.path))}/>{run&&validId(run.id)&&<Action title="Latest job ↗" onPress={()=>open(nativeRun(run.id))}/>}</View>}
 </Expand>}
function RunRow({r,open,preview}:{r:Run;open:(url:string)=>void;preview:boolean}){return <Expand title={formatOf(r.path)+' · '+label(r.path)} subtitle={when(r.created)+' · '+(r.duration===null?'—':(r.duration/1000).toFixed(1)+' s')} badge={r.status}>
 <Copy muted>Started: {when(r.started)}</Copy><Copy muted>Scheduled: {when(r.scheduled)}</Copy>
 {!preview&&validId(r.id)&&<Action title="Native job / logs ↗" onPress={()=>open(nativeRun(r.id))}/>}
 </Expand>}
function ScheduleRow({v}:{v:Schedule}){return <Expand title={formatOf(v.script)+' · '+label(v.script)} subtitle={v.cron+' · '+v.timezone} badge={v.enabled?'Enabled':'Disabled'}><Copy muted>{v.path}</Copy><Copy>Read-only · manage production schedules in Windmill.</Copy></Expand>}
function HealthPanel({h,error,loading}:{h:Health|null;error:string;loading:boolean}){
 const pct=(n:number|null)=>n===null?'Unavailable':n.toFixed(1)+'%'
 return <Panel><Heading>System health</Heading>{error?<Copy>{error} Previous sample may be stale.</Copy>:null}
 {h?<><Copy muted>{when(h.asOf)} · {h.scope}</Copy><View style={s.grid}><Metric name="CPU" value={pct(h.cpu)}/><Metric name="RAM" value={pct(h.ram?.percent??null)}/><Metric name="Disk" value={pct(h.disk?.percent??null)}/><Metric name="Uptime" value={h.uptime===null?'Unavailable':Math.floor(h.uptime/86400)+'d '+Math.floor(h.uptime%86400/3600)+'h'}/></View>
 <View style={s.line}><Copy>Windmill worker</Copy><Pill value={h.responding?'Responding':'Unavailable'}/></View><View style={s.line}><Copy>Current backup</Copy><Pill value={h.backupVerified?'Verified':'Not verified'}/></View>
 {h.services.map(x=><View key={x.name} style={s.line}><Copy>{x.name}</Copy><Pill value={x.ok?'Available':'Unavailable'}/></View>)}
 {h.warnings.map((x,i)=><Text key={i} style={{color:x.level==='critical'?C.red:C.warn,fontSize:13}}>{x.message}</Text>)}</>:<Copy muted>{loading?'Reading health…':'No health sample available.'}</Copy>}
 </Panel>
}
export function AmpCoreXScreen(){
 const [tab,setTab]=useState<Tab>('Overview'),[format,setFormat]=useState<FormatChoice>('All'),[planner,setPlanner]=useState(false)
 const [query,setQuery]=useState(''),[stage,setStage]=useState<string>('All'),[failedOnly,setFailedOnly]=useState(false),[limit,setLimit]=useState(PAGE),[linkError,setLinkError]=useState(false)
 const {width,fontScale}=useWindowDimensions()
 const live=useOperatorDashboard(!planner,tab==='Overview'||tab==='Configuration')
 const snapshot=live.snapshot,fmt=formatMap[format]
 const videos=useMemo(()=>(snapshot?.pipelines??[]).flatMap(p=>p?.videos??[]).filter(v=>fmt==='All'||v.format===fmt).sort((a,b)=>b.id.localeCompare(a.id,'en',{numeric:true})),[snapshot,fmt])
 const visible=videos.filter(v=>(stage==='All'||v.stage===stage)&&(v.id+' '+v.title).toLowerCase().includes(query.toLowerCase()))
 const agents=(snapshot?.agents??[]).filter(a=>matchesFormat(fmt,a.path)).sort((a,b)=>a.path.localeCompare(b.path,'en',{numeric:true}))
 const runs=(snapshot?.runs??[]).filter(r=>matchesFormat(fmt,r.path)).sort((a,b)=>(b.created??'').localeCompare(a.created??''))
 const failed=runs.filter(r=>r.status==='Failed')
 const costs=costSummary(videos)
 const selectedPipelines=(snapshot?.pipelines??[]).filter((_,i)=>fmt==='All'||fmt===(i===0?'SF':'LF'))
 const partial=!snapshot||selectedPipelines.some(p=>!p)
 const errors=snapshot?.errors??[]
 const open=(url:string)=>{if(live.preview)return;setLinkError(false);void Linking.openURL(url).catch(()=>setLinkError(true))}
 const select=(t:Tab)=>{setTab(t);setQuery('');setLimit(PAGE);setFailedOnly(false)}
 if(planner)return <LocalPlanner onBack={()=>setPlanner(false)}/>
 return <ScrollView style={{backgroundColor:C.bg}} contentContainerStyle={s.screen} contentInsetAdjustmentBehavior="automatic" refreshControl={<RefreshControl refreshing={live.loading} onRefresh={live.refresh} tintColor={C.teal}/>}>
 <View style={s.header}><View style={s.flex}><Image source={{uri:operatorLogo}} resizeMode="contain" accessibilityLabel="AmpCoreX" style={s.logo}/><Text accessibilityRole="header" style={s.title}>Control Center</Text></View><Pressable accessibilityRole="button" accessibilityLabel="Refresh live data" disabled={live.preview||!live.connected||live.loading} onPress={live.refresh} style={s.action}><Ionicons name="refresh" size={22} color={C.teal}/></Pressable></View>
 <View style={s.line}><Text style={s.muted}>{live.preview?'Sample data · Offline preview':live.loading?'Refreshing…':live.error?'Refresh failed':snapshot?'Connected · Read-only':'Not synchronized'}</Text><Text style={s.muted}>{snapshot&&!live.preview?when(snapshot.asOf):''}</Text></View>
 {!live.preview&&!live.connected&&<Copy muted>Uses your saved private iPhone connection in Settings.</Copy>}
 {!!live.error&&<Text style={s.warning}>{live.error}</Text>}{linkError&&<Text style={s.warning}>Could not open source link.</Text>}
 {!!errors.length&&<Panel><Text style={s.warning}>Partial access · {errors.join(' · ')}. Missing data is not zero.</Text></Panel>}
 <View style={s.nav}>{tabs.map(t=><Pressable key={t} accessibilityRole="tab" accessibilityState={{selected:t===tab}} onPress={()=>select(t)} style={[s.navTab,{width:width/fontScale<330?'48%':'32%'},t===tab&&s.selected]}><Text style={[s.optionText,t===tab&&s.accent]}>{t}</Text></Pressable>)}</View>
 <Options items={formats} value={format} name="Production format" onChange={v=>{setFormat(v);setLimit(PAGE)}}/>
 {tab==='Overview'&&<>
 <View style={s.grid}><Metric name="Videos" value={partial?'—':String(videos.length)}/><Metric name="Published" value={partial?'—':String(videos.filter(v=>v.status==='Published').length)}/><Metric name="Failed runs (recent)" value={!snapshot||errors.includes('runs')?'—':String(failed.length)}/><Metric name="Waiting" value={partial?'—':String(videos.filter(v=>v.status==='Wait').length)}/></View>
 <Heading>Video status</Heading><Search value={query} onChange={v=>{setQuery(v);setLimit(PAGE)}} placeholder="Find video ID or title"/><Options items={['All',...stages]} value={stage} name="Production stage" onChange={v=>{setStage(v);setLimit(PAGE)}}/><Copy muted>{partial?'Source incomplete · ':''}{visible.length} returned videos</Copy>
 {visible.slice(0,limit).map(v=><VideoRow key={v.format+v.id} v={v} open={open} preview={live.preview}/>)}{visible.length>limit&&<Action title="Show more videos" onPress={()=>setLimit(n=>n+PAGE)}/>}
 <Heading>Recent failed runs</Heading>{failed.slice(0,8).map(r=><RunRow key={r.id} r={r} open={open} preview={live.preview}/>)}{!failed.length&&<Copy muted>{!snapshot||errors.includes('runs')?'Run history unavailable.':'No failures in returned recent jobs.'}</Copy>}
 <HealthPanel h={live.health} error={live.healthError} loading={live.loading}/>
 </>}
 {tab==='Agents'&&<><Heading>Agent inventory</Heading><Search value={query} onChange={setQuery} placeholder="Find agent or version"/><Copy muted>{agents.length} returned agents · deployed source metadata</Copy>
 {agents.filter(a=>(a.path+' '+a.summary+' '+a.version+' '+a.model).toLowerCase().includes(query.toLowerCase())).map(a=><AgentRow key={a.path} a={a} run={runs.find(r=>r.path===a.path&&r.status!=='Queued')} open={open} preview={live.preview}/>)}{!snapshot&&<Copy muted>Agent inventory unavailable.</Copy>}</>}
 {tab==='Runs'&&<><Heading>Recent production jobs</Heading><Options items={['All','Failed only'] as const} name="Run filter" value={failedOnly?'Failed only':'All'} onChange={v=>{setFailedOnly(v==='Failed only');setLimit(PAGE)}}/>{(failedOnly?failed:runs).slice(0,limit).map(r=><RunRow key={r.id} r={r} open={open} preview={live.preview}/>)}{(failedOnly?failed:runs).length>limit&&<Action title="Show more runs" onPress={()=>setLimit(n=>n+PAGE)}/>}<Copy muted>{!snapshot||errors.includes('runs')?'Run history unavailable.':'Recent returned jobs only; not a complete historical ledger.'}</Copy></>}
 {tab==='Schedules'&&<><Heading>Native schedules</Heading>{(snapshot?.schedules??[]).filter(v=>matchesFormat(fmt,v.script)).map(v=><ScheduleRow key={v.path} v={v}/>)}<Copy muted>{!snapshot||errors.includes('schedules')?'Schedule inventory unavailable.':'Read-only schedule inventory · native management to follow.'}</Copy>{!live.preview&&<Action title="Manage in Windmill ↗" onPress={()=>open(dashboard)}/>}</>}
 {tab==='Costs'&&<><Heading>Production costs</Heading><View style={s.grid}><Metric name="Recorded total" value={partial?'Unavailable':money(costs.total)}/><Metric name="Average per costed video" value={partial?'Unavailable':money(costs.average)}/><Metric name="Cost coverage" value={partial?'Incomplete':costs.known+' / '+costs.count}/><Metric name="Unknown costs" value={partial?'—':String(costs.unknown)}/></View><Copy muted>Latest recorded cumulative costs · USD · unaudited. Unknown is not zero.</Copy>{videos.slice(0,limit).map(v=><View key={v.format+v.id} style={s.itemButton}><View style={s.flex}><Text style={s.itemTitle}>{v.id}</Text><Text style={s.muted}>{v.title} · {v.stage}</Text></View><Text style={s.accent}>{money(v.cost,6)}</Text></View>)}{videos.length>limit&&<Action title="Show more costs" onPress={()=>setLimit(n=>n+PAGE)}/>}</>}
 {tab==='Configuration'&&<><Panel><Heading>Configuration</Heading><Copy>Workspace: ampcorex</Copy><Copy muted>{snapshot?.pipelines.filter(Boolean).length??0} / 2 pipelines available · Europe/Oslo</Copy>{!live.preview&&<><Action title="Operator dashboard ↗" onPress={()=>open(dashboard)}/><Action title="Native Windmill ↗" onPress={()=>open(windmill+'/')}/>{snapshot?.pipelines.filter(p=>p!==null).map(p=>p&&validId(p.id)?<Action key={p.format} title={p.format+' pipeline ↗'} onPress={()=>open('https://docs.google.com/spreadsheets/d/'+p.id+'/edit')}/>:null)}<Action title="Migration amendment ↗" onPress={()=>open('https://docs.google.com/document/d/17LJL5uEaDtpmxCNkbgXJ-uQDkFFQcw_5XjS17APJGpE/edit')}/><Action title="Progress / recovery evidence ↗" onPress={()=>open('https://docs.google.com/document/d/1wdpUhGVDwI7UKfkl3RG5g-m4x9YwYBNTeoTgVdbBbJc/edit')}/></>}<Action title="Local planning records" onPress={()=>setPlanner(true)}/></Panel><HealthPanel h={live.health} error={live.healthError} loading={live.loading}/></>}
 {snapshot?.pipelines.flatMap(p=>p?.warnings??[]).length? <Panel><Heading>Source warnings</Heading>{snapshot.pipelines.flatMap(p=>p?.warnings??[]).map((w,i)=><Text key={i} style={s.warning}>{w}</Text>)}</Panel>:null}
 <Text style={[s.muted,{textAlign:'center'}]}>AmpCoreX · Read-only control center · Europe/Oslo</Text>
 </ScrollView>
}
const s=StyleSheet.create({
 screen:{paddingHorizontal:12,paddingTop:10,paddingBottom:30,gap:10,width:'100%',maxWidth:760,alignSelf:'center'},
 header:{flexDirection:'row',alignItems:'center',gap:10,padding:12,backgroundColor:C.panel,borderWidth:1,borderColor:C.border,borderRadius:10},
 logo:{width:146,height:43,marginBottom:4},title:{color:C.text,fontSize:19,fontWeight:'700'},heading:{color:C.text,fontSize:17,fontWeight:'700'},
 flex:{flex:1,minWidth:0},copy:{color:C.text,fontSize:13,lineHeight:19,flexShrink:1},muted:{color:C.muted,fontSize:12,lineHeight:17,flexShrink:1},accent:{color:C.teal,fontWeight:'700'},warning:{color:C.warn,fontSize:13,lineHeight:18},
 line:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:8,flexWrap:'wrap'},wrap:{flexDirection:'row',flexWrap:'wrap',gap:6,alignItems:'center'},
 nav:{flexDirection:'row',flexWrap:'wrap',gap:5},navTab:{minHeight:44,borderColor:C.border,borderWidth:1,borderRadius:7,justifyContent:'center',alignItems:'center',padding:5,backgroundColor:C.panel},
 selected:{borderColor:C.teal,backgroundColor:'#193B46'},option:{minHeight:44,borderColor:C.border,borderWidth:1,borderRadius:7,justifyContent:'center',paddingHorizontal:9,paddingVertical:5,backgroundColor:C.panel},optionText:{color:C.muted,fontSize:12,fontWeight:'600',textAlign:'center'},
 panel:{borderWidth:1,borderColor:C.border,backgroundColor:C.panel,borderRadius:9,padding:11,gap:9},
 grid:{flexDirection:'row',flexWrap:'wrap',gap:7},metric:{flexGrow:1,flexBasis:'45%',backgroundColor:C.panel,borderColor:C.border,borderWidth:1,borderRadius:8,padding:10,gap:4},metricValue:{color:C.teal,fontSize:20,fontWeight:'700',fontVariant:['tabular-nums']},
 action:{minHeight:44,minWidth:44,borderWidth:1,borderColor:C.border,borderRadius:7,justifyContent:'center',paddingHorizontal:10,paddingVertical:6,alignItems:'center',backgroundColor:C.inset},actionText:{color:C.teal,fontSize:13,fontWeight:'600'},
 input:{minHeight:44,borderWidth:1,borderColor:C.border,borderRadius:7,backgroundColor:C.inset,color:C.text,paddingHorizontal:10,paddingVertical:8,fontSize:14},
 item:{borderWidth:1,borderColor:C.border,borderRadius:8,backgroundColor:C.panel,overflow:'hidden'},itemButton:{minHeight:58,padding:10,flexDirection:'row',alignItems:'center',gap:7,backgroundColor:C.panel,borderRadius:8},itemTitle:{color:C.text,fontWeight:'700',fontSize:14,lineHeight:20},pill:{borderWidth:1,borderRadius:5,paddingVertical:3,paddingHorizontal:6,fontSize:11,fontWeight:'600',flexShrink:1},detail:{borderTopWidth:1,borderColor:C.border,padding:10,gap:8},
})
