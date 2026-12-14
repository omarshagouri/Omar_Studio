import { createHash } from 'node:crypto'
import { audience, agentsAudience, secretaryReadinessAudience } from './dashboard-identity.mjs'
import { decodeAgentSnapshot } from '../src/features/ampcorex/agents.ts'
import { decodePipelineSnapshot } from '../src/features/ampcorex/pipeline.ts'

async function get(url, token) {
  return fetch(url, { headers: token ? { Authorization: 'Bearer ' + token } : {}, redirect: 'error', signal: AbortSignal.timeout(25000) })
}
async function identity(target) {
  const request = new URL(process.env.ACTIONS_ID_TOKEN_REQUEST_URL)
  request.searchParams.set('audience', target)
  const response = await get(request, process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN)
  if (!response.ok) throw Error('Workflow identity unavailable')
  const { value } = await response.json()
  if (typeof value !== 'string') throw Error('Invalid identity response')
  return value
}
const origin = 'https://ampcorex-omar-api.pages.dev'
const health = await get(origin + '/health')
const h = await health.json()
if (!health.ok || !h.ok || h.meetingFallback !== 'cloudflare' || !h.meetingEmail) throw Error('Existing backend health regression')
for (const path of ['/v1/meeting-email-recipient', '/v1/ampcorex/pipelines', '/v1/ampcorex/agents', '/v1/secretary/readiness', '/v1/secretary/snapshot']) {
  const response = await get(origin + path)
  if (response.status !== 401) throw Error('Private route exposed: ' + path)
}
async function privateRead(target) {
  const response = await get(target, await identity(target))
  if (!response.ok) throw Error('Private read failed: ' + new URL(target).pathname + ' HTTP ' + response.status)
  if (response.headers.get('cache-control') !== 'private, no-store' || response.headers.has('access-control-allow-origin')) throw Error('Unexpected private response policy')
  return response.json()
}
const pipeline = decodePipelineSnapshot(await privateRead(audience))
console.log('Existing production pipelines verified:', pipeline.tabs.length, 'tabs, digest', createHash('sha256').update(JSON.stringify(pipeline.tabs)).digest('hex'))
const snapshot = decodeAgentSnapshot(await privateRead(agentsAudience))
for (const group of snapshot.formats) {
  if (group.agents === null || group.inventoryLimited || !group.agents.length) throw Error(group.format + ' agent inventory unavailable or incomplete')
  if (!group.runsAvailable) throw Error(group.format + ' recent job list unavailable (upstream response or access)')
  console.log(group.format + ' inventory: ' + group.agents.length + ' scripts; recent job list available; ' + group.agents.filter(agent => agent.lastRun !== null).length + ' with observed runs')
}
console.log('Authenticated private agent monitoring verified; no job executed.')

const secretaryStatus = await privateRead(secretaryReadinessAudience)
if (secretaryStatus.calendar !== true || secretaryStatus.mail !== true || secretaryStatus.tasks !== true || Object.keys(secretaryStatus).length !== 3) throw Error('Secretary source readiness failed')
console.log('Secretary personal Calendar, Gmail metadata and Tasks reads verified; no personal content logged.')
