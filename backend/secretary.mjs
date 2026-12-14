import { verifyDashboardIdentity, secretaryReadinessAudience } from './dashboard-identity.mjs'

const googleScopes = ['calendar.events.readonly', 'gmail.metadata', 'tasks.readonly'].map(s => 'https://www.googleapis.com/auth/' + s)
const gmailRoot = 'https://gmail.googleapis.com/gmail/v1/users/me/'
const calendarRoot = 'https://www.googleapis.com/calendar/v3/calendars/primary/events'
const taskRoot = 'https://tasks.googleapis.com/tasks/v1/'
const clean = (value, limit = 240) => typeof value === 'string' ? value.trim().slice(0, limit) : ''
const validId = v => typeof v === 'string' && v.length > 0 && v.length <= 512
const dateOnly = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
const instant = v => typeof v === 'string' && Number.isFinite(Date.parse(v)) ? new Date(v).toISOString() : null
const reply = (value, status = 200) => Response.json(value, { status, headers: {
  'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff',
} })
const unavailable = () => ({ status: 'unavailable', items: [], limited: false })
const ok = (items, limited = false) => ({ status: 'ok', items, limited })
function list(value, key, max) {
  const items = value?.[key] ?? []
  if (!Array.isArray(items) || items.length > max) throw Error('Unexpected source response')
  return items
}
function url(base, params) {
  const out = new URL(base)
  for (const [key, value] of params) out.searchParams.append(key, String(value))
  return out
}
function reminders(value) {
  if (!Array.isArray(value)) return []
  return [...new Set(value.map(v => v?.minutes).filter(n => Number.isInteger(n) && n >= 0 && n <= 40320))].sort((a,b) => a-b).slice(0,5)
}
async function calendar(read, now) {
  const source = await read(url(calendarRoot, [
    ['timeMin', now.toISOString()], ['timeMax', new Date(+now + 30 * 86400000).toISOString()],
    ['singleEvents', true], ['orderBy','startTime'], ['showDeleted',false], ['timeZone','Europe/Oslo'],
    ['maxResults',50], ['fields','nextPageToken,defaultReminders(minutes),items(id,summary,start,end,status,reminders(useDefault,overrides(minutes)))'],
  ]))
  const items = []
  for (const event of list(source,'items',50)) {
    if (event.status === 'cancelled') continue
    const allDay = dateOnly(event.start?.date)
    const start = allDay ? event.start.date : instant(event.start?.dateTime)
    const end = allDay ? (dateOnly(event.end?.date) ? event.end.date : null) : instant(event.end?.dateTime)
    if (!validId(event.id) || !start || !end) throw Error('Unexpected event')
    const offsets = event.reminders?.useDefault === true ? reminders(source.defaultReminders) :
      event.reminders?.useDefault === false ? reminders(event.reminders.overrides) : null
    items.push({id:event.id, title:clean(event.summary) || 'Untitled event', start, end, allDay, reminderMinutes:offsets})
  }
  return ok(items, !!source.nextPageToken)
}
async function mail(read) {
  const source = await read(url(gmailRoot+'messages', [
    ['labelIds','INBOX'], ['labelIds','UNREAD'], ['maxResults',15], ['fields','messages(id),nextPageToken'],
  ]))
  const items = await Promise.all(list(source,'messages',15).map(async message => {
    if (!validId(message.id)) throw Error('Unexpected message')
    const m = await read(url(gmailRoot+'messages/'+encodeURIComponent(message.id), [
      ['format','metadata'], ['metadataHeaders','From'], ['metadataHeaders','Subject'],
      ['fields','id,internalDate,payload(headers(name,value))'],
    ]))
    if (m.id !== message.id || !Array.isArray(m.payload?.headers)) throw Error('Unexpected metadata')
    const header = name => clean(m.payload.headers.find(h => String(h?.name).toLowerCase() === name)?.value)
    const millis = Number(m.internalDate)
    const received = millis > 0 && Number.isFinite(millis) ? new Date(millis).toISOString() : null
    return {id:m.id, subject:header('subject') || '(No subject)', sender:header('from') || 'Unknown sender', received}
  }))
  items.sort((a,b) => (b.received ?? '').localeCompare(a.received ?? ''))
  return ok(items, !!source.nextPageToken)
}
async function tasks(read) {
  const source = await read(url(taskRoot+'users/@me/lists', [['maxResults',10], ['fields','nextPageToken,items(id,title)']]))
  let limited = !!source.nextPageToken
  const groups = await Promise.all(list(source,'items',10).map(async l => {
    if (!validId(l.id)) throw Error('Unexpected task list')
    const result = await read(url(taskRoot+'lists/'+encodeURIComponent(l.id)+'/tasks', [
      ['maxResults',30], ['showCompleted',false], ['showDeleted',false], ['showHidden',false],
      ['fields','nextPageToken,items(id,title,due,status)'],
    ]))
    if (result.nextPageToken) limited = true
    return list(result,'items',30).filter(t => t.status === 'needsAction').map(t => {
      if (!validId(t.id)) throw Error('Unexpected task')
      const due = typeof t.due === 'string' && dateOnly(t.due.slice(0,10)) ? t.due.slice(0,10) : null
      return {id:l.id+':'+t.id, title:clean(t.title) || 'Untitled task', list:clean(l.title,120)||'Tasks', due}
    })
  }))
  return ok(groups.flat().sort((a,b)=>(a.due??'9999').localeCompare(b.due??'9999')),limited)
}

export async function secretary(request, authorized, env, provider, readiness = false) {
  if (readiness && !authorized && request.method === 'GET') {
    const token = request.headers.get('authorization')?.match(/^Bearer ([^ ]+)$/)?.[1]
    authorized = await verifyDashboardIdentity(token, provider, {}, secretaryReadinessAudience)
  }
  if (!authorized) return reply({error:'Unauthorized'},401)
  if (request.method !== 'GET') return reply({error:'Method not allowed'},405)
  const { SECRETARY_GOOGLE_CLIENT_ID:clientId, SECRETARY_GOOGLE_CLIENT_SECRET:clientSecret,
    SECRETARY_GOOGLE_REFRESH_TOKEN:refreshToken, SECRETARY_GOOGLE_ACCOUNT:account } = env
  if (![clientId,clientSecret,refreshToken,account].every(s => typeof s === 'string' && s.trim())) {
    return reply({error:'Personal Google connection not configured.',code:'not_configured'},503)
  }
  const controller = new AbortController()
  const timer = setTimeout(()=>controller.abort(),20000)
  try {
    const oauth = await provider('https://oauth2.googleapis.com/token',{
      method:'POST', body:new URLSearchParams({client_id:clientId,client_secret:clientSecret,refresh_token:refreshToken,grant_type:'refresh_token'}),
      redirect:'error',signal:controller.signal,
    })
    if (!oauth.ok) return reply({error:'Personal Google authorization unavailable.',code:'authorization'},502)
    const grant = await oauth.json()
    const scopes = typeof grant.scope === 'string' ? [...new Set(grant.scope.split(/\s+/).filter(Boolean))] : []
    if (typeof grant.access_token !== 'string' || scopes.length !== googleScopes.length || !googleScopes.every(s=>scopes.includes(s))) {
      return reply({error:'Secretary requires its separate read-only Google authorization.',code:'scopes'},403)
    }
    async function read(endpoint) {
      const response = await provider(endpoint,{method:'GET',headers:{Authorization:'Bearer '+grant.access_token,Accept:'application/json'},redirect:'error',signal:controller.signal})
      if (!response.ok) throw Error('Google read failed')
      const data = await response.json()
      if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error('Invalid Google response')
      return data
    }
    const profile = await read(url(gmailRoot+'profile',[['fields','emailAddress']]))
    if (typeof profile.emailAddress !== 'string' || profile.emailAddress.trim().toLowerCase() !== account.trim().toLowerCase()) {
      return reply({error:'Google account does not match the approved personal account.',code:'account'},403)
    }
    const now = new Date()
    const [calendarSection,mailSection,tasksSection] = await Promise.all([
      calendar(read,now).catch(unavailable), mail(read).catch(unavailable), tasks(read).catch(unavailable),
    ])
    if (readiness) {
      const result = {calendar:calendarSection.status==='ok',mail:mailSection.status==='ok',tasks:tasksSection.status==='ok'}
      return reply(result,Object.values(result).every(Boolean)?200:502)
    }
    return reply({syncedAt:now.toISOString(),calendar:calendarSection,mail:mailSection,tasks:tasksSection})
  } catch {
    return reply({error:'Personal Google data unavailable. Refresh to retry.',code:'unavailable'},502)
  } finally {
    clearTimeout(timer)
    controller.abort()
  }
}
