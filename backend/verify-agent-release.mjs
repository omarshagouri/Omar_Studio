import { createHash } from 'node:crypto'
import { audience, agentsAudience, secretaryReadinessAudience, operatorReadinessAudience } from './dashboard-identity.mjs'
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
for (const path of ['/v1/meeting-email-recipient', '/v1/ampcorex/pipelines', '/v1/ampcorex/agents', '/v1/secretary/readiness', '/v1/secretary/bridge', '/v1/ampcorex/operator', '/v1/ampcorex/operator/readiness']) {
  const response = await get(origin + path)
  if (response.status !== 401) throw Error('Private route exposed: ' + path)
}
async function privateRead(target) {
  const response = await get(target, await identity(target))
  if (!response.ok) {
    let detail=''
    if(target===secretaryReadinessAudience&&response.status===502){
      const diagnostic=await response.json().catch(()=>null)
      const allowed=['google_credentials','google_refresh','owner_identity','mailbox_lookup','owner_acl','mailbox_read','mailbox_schema','fixture_check','internal']
      if(allowed.includes(diagnostic?.stage))detail=' stage='+diagnostic.stage
      if(Number.isInteger(diagnostic?.upstream)&&diagnostic.upstream>=400&&diagnostic.upstream<=599)detail+=' upstream='+diagnostic.upstream
    }
    throw Error('Private read failed: '+new URL(target).pathname+' HTTP '+response.status+detail)
  }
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
if (secretaryStatus.ownerPrivate !== true || secretaryStatus.mailboxReadable !== true || secretaryStatus.fixtureVerified !== true || Object.keys(secretaryStatus).length !== 3) throw Error('Secretary bridge readiness failed')
const denied = await get(origin + '/v1/secretary/bridge', await identity(secretaryReadinessAudience))
if (denied.status !== 401) throw Error('Secretary content exposed to workflow identity')
const deniedWrite = await fetch(origin + '/v1/secretary/bridge', {method:'POST',headers:{Authorization:'Bearer '+await identity(secretaryReadinessAudience),'Content-Type':'application/json'},body:'{}',redirect:'error',signal:AbortSignal.timeout(10000)})
if (deniedWrite.status !== 401) throw Error('Secretary writes exposed to workflow identity')
console.log('Secretary owner-private mailbox and existing Dot result verified; no personal content logged or production rows changed.')

const operatorStatus=await privateRead(operatorReadinessAudience)
if(operatorStatus.schema!==1||operatorStatus.pipelines!==2||operatorStatus.agents<16||!operatorStatus.runsAvailable||!operatorStatus.schedulesAvailable||operatorStatus.errors!==0||!operatorStatus.workerResponding)throw Error('Operator readiness failed: '+JSON.stringify(operatorStatus))
const operatorDenied=await get(origin+'/v1/ampcorex/operator',await identity(operatorReadinessAudience))
if(operatorDenied.status!==401)throw Error('Operator content exposed to workflow identity')
console.log('Operator snapshot and health verified:',operatorStatus.pipelines,'pipelines;',operatorStatus.agents,'agents; runs, schedules and worker available. No production agent executed.')
