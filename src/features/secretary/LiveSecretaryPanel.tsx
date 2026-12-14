import { useState } from 'react'
import { Pressable,StyleSheet,View } from 'react-native'
import { Action,Card,Glyph,Label } from '../../ui/components'
import { useStudioTheme } from '../../ui/theme'
import { useSecretary } from './useSecretary'
import type { EventRow } from './snapshot'

const tabs=[{id:'calendar',title:'Calendar',icon:'calendar-outline'},{id:'mail',title:'Unread mail',icon:'mail-outline'},{id:'tasks',title:'Google Tasks',icon:'list-outline'}] as const
const formatDate=(value:string)=>new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Oslo',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(value))
const formatDay=(value:string)=>new Intl.DateTimeFormat('en-GB',{timeZone:'UTC',day:'numeric',month:'short',year:'numeric'}).format(new Date(value+'T00:00:00Z'))
function eventTime(e:EventRow){
  if(e.allDay)return formatDay(e.start)+' · All day'
  return formatDate(e.start)+' – '+formatDate(e.end)
}
export function LiveSecretaryPanel(){
  const {colors}=useStudioTheme()
  const live=useSecretary()
  const [tab,setTab]=useState<(typeof tabs)[number]['id']>('calendar')
  const [limit,setLimit]=useState(12)
  const snapshot=live.snapshot
  const active=snapshot?.[tab]
  return <Card>
    <View style={styles.heading}>
      <Glyph name="calendar-outline"/>
      <View style={styles.grow}><Label variant="heading">Personal agenda</Label><Label variant="caption" tone="muted">{live.preview?'Fictional browser preview':'Google · read-only · Europe/Oslo'}</Label></View>
      {!live.preview&&live.connected&&<Pressable accessibilityRole="button" accessibilityLabel="Refresh personal agenda" disabled={live.loading} onPress={live.refresh} style={[styles.refresh,{backgroundColor:colors.tint}]}><Glyph name="refresh-outline" size={20}/></Pressable>}
    </View>
    {!live.preview&&!live.connected&&<Label tone="muted">Connect the private backend in Settings.</Label>}
    {live.loading&&<Label tone="muted">Loading personal agenda…</Label>}
    {!!live.error&&<><Label tone="danger">{live.error}</Label><Action title="Retry" icon="refresh-outline" onPress={live.refresh}/></>}
    {snapshot&&<>
      <View style={styles.tabs}>
        {tabs.map(t=><Pressable key={t.id} accessibilityRole="button" accessibilityState={{selected:tab===t.id}} onPress={()=>{setTab(t.id);setLimit(12)}} style={[styles.tab,{borderColor:tab===t.id?colors.accent:colors.border,backgroundColor:tab===t.id?colors.tint:colors.surface}]}>
          <Glyph name={t.icon} size={19}/><Label variant="caption" tone={tab===t.id?'accent':'muted'}>{t.title}</Label>
          <Label variant="heading">{snapshot[t.id].status==='ok'?String(snapshot[t.id].items.length)+(snapshot[t.id].limited?'+':''):'—'}</Label>
        </Pressable>)}
      </View>
      <Label variant="caption" tone="muted">{tab==='calendar'?'Primary calendar · next 30 days':tab==='mail'?'Unread inbox · up to 15 recent messages':'Open tasks · first 10 lists'}</Label>
      {active?.status==='unavailable'&&<Label tone="danger">This source could not be read. Other sources remain available.</Label>}
      {active?.status==='ok'&&!active.items.length&&<Label tone="muted">Nothing to show in this view.</Label>}
      {tab==='calendar'&&snapshot.calendar.items.slice(0,limit).map(e=><View key={e.id} style={[styles.item,{borderColor:colors.border}]}>
        <Label>{e.title}</Label><Label tone="muted" variant="caption">{eventTime(e)}</Label>
        <Label variant="caption" tone={e.reminderMinutes?.length===0?'danger':'muted'}>{e.reminderMinutes===null?'Reminder setting unavailable':e.reminderMinutes.length?'Reminder · '+e.reminderMinutes.map(n=>n+' min before').join(', '):'No reminder configured'}</Label>
      </View>)}
      {tab==='mail'&&snapshot.mail.items.slice(0,limit).map(m=><View key={m.id} style={[styles.item,{borderColor:colors.border}]}>
        <Label>{m.subject}</Label><Label variant="caption" tone="muted">{m.sender}{m.received?' · '+formatDate(m.received):''}</Label>
      </View>)}
      {tab==='tasks'&&snapshot.tasks.items.slice(0,limit).map(t=><View key={t.id} style={[styles.item,{borderColor:colors.border}]}>
        <Label>{t.title}</Label><Label variant="caption" tone="muted">{t.list}{t.due?' · Due '+formatDay(t.due):' · No deadline'}</Label>
      </View>)}
      {!!active&&active.items.length>limit&&<Action title="Show more" icon="chevron-down-outline" onPress={()=>setLimit(n=>n+20)}/>}
      {active?.limited&&<Label tone="muted" variant="caption">More records exist at the source; this view is limited.</Label>}
      <Label tone="muted" variant="caption">{live.preview?'Sample data only':'Read-only · refreshed '+formatDate(snapshot.syncedAt)}</Label>
    </>}
  </Card>
}
const styles=StyleSheet.create({heading:{flexDirection:'row',alignItems:'center',gap:10},grow:{flex:1},refresh:{padding:10,borderRadius:12},tabs:{flexDirection:'row',gap:6},tab:{flex:1,borderWidth:1,borderRadius:12,alignItems:'center',paddingVertical:10,paddingHorizontal:3,gap:4},item:{borderTopWidth:StyleSheet.hairlineWidth,paddingVertical:10,gap:4}})
