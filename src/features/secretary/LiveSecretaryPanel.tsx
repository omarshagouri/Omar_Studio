import { useRef,useState } from 'react'
import { Pressable,StyleSheet,View } from 'react-native'
import { Action,Card,Glyph,Label } from '../../ui/components'
import { Field,ErrorText,Choice } from '../../ui/Fields'
import { useStudioTheme } from '../../ui/theme'
import { makeId } from '../../workspace/model'
import { useSecretary } from './useSecretary'
import type { DotRequest,RequestStatus } from './snapshot'
const labels:Record<RequestStatus,string>={PENDING:'Queued',PROCESSING:'Processing',COMPLETED:'Answered',FAILED:'Failed',NEEDS_APPROVAL:'Needs review',REVIEW:'Check result'}
const formatDate=(v:string)=>new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Oslo',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(v))
function RequestCard({item}:{item:DotRequest}){
  const {colors}=useStudioTheme()
  const [expanded,setExpanded]=useState(false)
  return <View style={[styles.item,{borderColor:colors.border}]}>
    <Pressable accessibilityRole="button" accessibilityState={{expanded}} onPress={()=>setExpanded(v=>!v)} style={styles.itemHeader}>
      <View style={styles.grow}>
        <Label tone={item.status==='FAILED'||item.status==='REVIEW'?'danger':'accent'} variant="caption">{labels[item.status]} · {formatDate(item.createdAt)}</Label>
        <Label>{expanded||item.prompt.length<=160?item.prompt:item.prompt.slice(0,157)+'…'}</Label>
      </View>
      <Glyph name={expanded?'chevron-up-outline':'chevron-down-outline'} size={19}/>
    </Pressable>
    {expanded&&<>
      {item.answer?<><Label variant="caption" tone="muted">{item.processor} · {item.processedAt?formatDate(item.processedAt):''}</Label><Label>{item.answer}</Label></>:
        <Label variant="caption" tone="muted">{item.status==='REVIEW'?'Request and result records do not agree. Review the private mailbox.':'Awaiting a verified response from Dot.'}</Label>}
      <Label variant="caption" tone="muted">{item.requestId}</Label>
      {item.status==='NEEDS_APPROVAL'&&<Label variant="caption" tone="muted">Discuss the proposed action with Dot directly. Nothing is executed from this queue.</Label>}
    </>}
  </View>
}
export function LiveSecretaryPanel(){
  const {colors}=useStudioTheme()
  const bridge=useSecretary()
  const [draft,setDraft]=useState('')
  const [submissionError,setSubmissionError]=useState('')
  const [message,setMessage]=useState('')
  const [filter,setFilter]=useState<'All'|'Open'|'Answered'>('All')
  const [limit,setLimit]=useState(12)
  const retry=useRef<{requestId:string;prompt:string}|null>(null)
  const locked=useRef(false)
  const snapshot=bridge.snapshot
  const done=(i:DotRequest)=>['COMPLETED','FAILED','NEEDS_APPROVAL'].includes(i.status)
  const items=(snapshot?.items??[]).filter(i=>filter==='All'||(filter==='Open'?!done(i):done(i)))
  async function submit(){
    if(locked.current||!bridge.connected||!draft.trim())return
    locked.current=true
    setSubmissionError('');setMessage('')
    const prompt=draft.trim()
    if(!retry.current||retry.current.prompt!==prompt)retry.current={requestId:'DOT-'+makeId()+'-'+makeId(),prompt}
    try{
      await bridge.send(retry.current)
      retry.current=null;setDraft('');setFilter('All');setMessage('Request queued. Open Dot and ask it to process pending Secretary requests unless you have enabled its automatic schedule.')
    }catch{setSubmissionError('Request not confirmed. Refresh the queue or retry the same message; do not submit a second copy.')}
    finally{locked.current=false}
  }
  return <Card>
    <View style={styles.heading}>
      <Glyph name="chatbubble-ellipses-outline"/>
      <View style={styles.grow}><Label variant="heading">Ask Dot</Label><Label tone="muted" variant="caption">{bridge.preview?'Fictional browser preview':'Private Secretary · advisory requests'}</Label></View>
      {!bridge.preview&&bridge.connected&&<Pressable accessibilityRole="button" accessibilityLabel="Refresh Dot requests" disabled={bridge.loading||bridge.sending} onPress={bridge.refresh} style={[styles.refresh,{backgroundColor:colors.tint}]}><Glyph name="refresh-outline" size={20}/></Pressable>}
    </View>
    {!bridge.preview&&!bridge.connected&&<Label tone="muted">Connect the private backend in Settings.</Label>}
    <Label tone="muted" variant="caption">Requests are queued for Dot, not instant chat. Advice only; no emails, events, tasks or other actions are executed from this queue.</Label>
    <Field label="What do you need help with?" value={draft} onChange={setDraft} multiline maxLength={3000} editable={!bridge.preview&&bridge.connected&&!bridge.sending}/>
    <Action title={bridge.sending?'Submitting…':'Send to Dot'} icon="send-outline" disabled={bridge.preview||!bridge.connected||bridge.sending||!draft.trim()||!snapshot||snapshot.pendingCount>=snapshot.maxOpen||snapshot.remaining===0} onPress={()=>void submit()}/>
    <ErrorText message={submissionError||bridge.error}/>
    {!!message&&<Label tone="muted" variant="caption">{message}</Label>}
    {bridge.loading&&<Label tone="muted">Refreshing Secretary…</Label>}
    {snapshot&&<>
      <View style={styles.stats}>
        <View style={[styles.stat,{backgroundColor:colors.tint}]}><Label variant="heading" tone="accent">{snapshot.pendingCount}</Label><Label variant="caption" tone="muted">Open requests</Label></View>
        <View style={[styles.stat,{backgroundColor:colors.tint}]}><Label variant="heading" tone="accent">{snapshot.items.filter(done).length}{snapshot.historyLimited?'+':''}</Label><Label variant="caption" tone="muted">Recent results</Label></View>
      </View>
      <Choice label="Requests" choices={['All','Open','Answered'] as const} value={filter} onChange={v=>{setFilter(v);setLimit(12)}}/>
      {!items.length&&<Label tone="muted">No requests in this view.</Label>}
      {items.slice(0,limit).map(item=><RequestCard key={item.requestId} item={item}/>)}
      {items.length>limit&&<Action title="Show more" icon="chevron-down-outline" onPress={()=>setLimit(n=>n+20)}/>}
      {snapshot.historyLimited&&<Label tone="muted" variant="caption">Showing up to 50 recent results and all open requests. Older records stay in the private mailbox.</Label>}
      <Label tone="muted" variant="caption">{bridge.preview?'Sample data only':'Last refresh '+formatDate(snapshot.syncedAt)+' · '+snapshot.remaining+' mailbox rows available'}</Label>
    </>}
  </Card>
}
const styles=StyleSheet.create({heading:{flexDirection:'row',alignItems:'center',gap:10},grow:{flex:1,gap:4},refresh:{padding:10,borderRadius:12},stats:{flexDirection:'row',gap:8},stat:{flex:1,padding:12,borderRadius:12,gap:4},item:{borderTopWidth:StyleSheet.hairlineWidth,paddingVertical:12,gap:8},itemHeader:{flexDirection:'row',gap:10,alignItems:'center'}})
