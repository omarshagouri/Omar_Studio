export type EventRow = { id:string; title:string; start:string; end:string; allDay:boolean; reminderMinutes:number[] | null }
export type MailRow = { id:string; subject:string; sender:string; received:string | null }
export type GoogleTaskRow = { id:string; title:string; list:string; due:string | null }
export type Section<T> = { status:'ok'|'unavailable'; items:T[]; limited:boolean }
export type SecretarySnapshot = { syncedAt:string; calendar:Section<EventRow>; mail:Section<MailRow>; tasks:Section<GoogleTaskRow> }
function record(value:unknown):Record<string,unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Invalid Secretary response.')
  return value as Record<string,unknown>
}
function text(value:unknown, max=240):string {
  if (typeof value !== 'string' || !value.length || value.length > max) throw Error('Invalid Secretary text.')
  return value
}
function date(value:unknown, only=false):string {
  const s=text(value,40)
  if ((only ? !/^\d{4}-\d{2}-\d{2}$/.test(s) : !/^\d{4}-\d{2}-\d{2}T/.test(s)) || !Number.isFinite(Date.parse(s))) throw Error('Invalid Secretary date.')
  return s
}
function section<T>(value:unknown,max:number,decode:(row:unknown)=>T):Section<T> {
  const s=record(value)
  if ((s.status !== 'ok' && s.status !== 'unavailable') || typeof s.limited !== 'boolean' || !Array.isArray(s.items) || s.items.length>max || (s.status==='unavailable' && s.items.length)) throw Error('Invalid Secretary section.')
  return {status:s.status,limited:s.limited,items:s.items.map(decode)}
}
export function decodeSecretarySnapshot(value:unknown):SecretarySnapshot {
  const v=record(value)
  return {syncedAt:date(v.syncedAt),calendar:section(v.calendar,50,row=>{
    const e=record(row)
    if(typeof e.allDay!=='boolean')throw Error('Invalid event.')
    const r=e.reminderMinutes
    if(r!==null && (!Array.isArray(r)||r.length>5||!r.every(n=>Number.isInteger(n)&&n>=0&&n<=40320)))throw Error('Invalid event reminders.')
    return {id:text(e.id,512),title:text(e.title),start:date(e.start,e.allDay),end:date(e.end,e.allDay),allDay:e.allDay,reminderMinutes:r as number[]|null}
  }),mail:section(v.mail,15,row=>{
    const m=record(row)
    return {id:text(m.id,512),subject:text(m.subject),sender:text(m.sender),received:m.received===null?null:date(m.received)}
  }),tasks:section(v.tasks,300,row=>{
    const t=record(row)
    return {id:text(t.id,1025),title:text(t.title),list:text(t.list,120),due:t.due===null?null:date(t.due,true)}
  })}
}
export const previewSecretary: SecretarySnapshot={
  syncedAt:'2026-01-01T09:00:00Z',
  calendar:{status:'ok',limited:false,items:[
    {id:'sample-1',title:'Example appointment',start:'2026-01-02T09:00:00Z',end:'2026-01-02T09:30:00Z',allDay:false,reminderMinutes:[30]},
    {id:'sample-2',title:'Example family activity',start:'2026-01-03',end:'2026-01-04',allDay:true,reminderMinutes:[]},
  ]},
  mail:{status:'ok',limited:false,items:[{id:'sample-mail',subject:'Example unread message',sender:'Example sender',received:'2026-01-01T08:00:00Z'}]},
  tasks:{status:'ok',limited:false,items:[{id:'sample-task',title:'Example follow-up',list:'Example list',due:'2026-01-03'}]},
}
