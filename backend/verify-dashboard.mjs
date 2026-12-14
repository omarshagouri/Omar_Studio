import { createHash } from 'node:crypto'
import { Buffer } from 'node:buffer'
import { audience, verifyDashboardIdentity } from './dashboard-identity.mjs'
import { decodePipelineSnapshot } from '../src/features/ampcorex/pipeline.ts'

const url = new URL(process.env.ACTIONS_ID_TOKEN_REQUEST_URL)
url.searchParams.set('audience', audience)
const options = token => ({ headers: { Authorization: 'Bearer ' + token }, redirect: 'error', signal: AbortSignal.timeout(25000) })
const identity = await fetch(url, options(process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN))
if (!identity.ok) throw Error('Identity request failed')
const { value } = await identity.json()
if (!await verifyDashboardIdentity(value)) {
  const claims = JSON.parse(Buffer.from(value.split('.')[1], 'base64url').toString())
  const expected = process.env
  const repo = expected.GITHUB_REPOSITORY
  const ref = expected.GITHUB_REF
  const immutable = repo.replace('/', '@' + expected.GITHUB_REPOSITORY_OWNER_ID + '/') + '@' + expected.GITHUB_REPOSITORY_ID
  console.log('Identity checks', {
    repository: claims.repository === repo, ownerId: claims.repository_owner_id === '54631368',
    repoId: claims.repository_id === '1462857800', ref: claims.ref === ref,
    immutableSubject: claims.sub === 'repo:' + immutable + ':ref:' + ref,
    audience: claims.aud === audience, workflow: claims.workflow_ref === expected.GITHUB_WORKFLOW_REF,
    commit: claims.workflow_sha === claims.sha, event: claims.event_name === 'push',
    lifetime: claims.exp - claims.iat <= 600, valid: claims.nbf <= Date.now()/1000,
  })
  throw Error('Workflow identity rejected')
}
console.log('Verified GitHub signature, workflow scope and expiry')
if (!process.argv.includes('--identity-only')) {
  const response = await fetch(audience, options(value))
  const stage = response.headers.get('x-dashboard-check')
  if (!response.ok) throw Error('Dashboard HTTP ' + response.status + ' at ' + (/^[a-z-]{1,20}$/.test(stage ?? '') ? stage : 'unknown'))
  if (response.headers.has('access-control-allow-origin') || response.headers.get('cache-control') !== 'private, no-store') {
    throw Error('Unexpected response policy')
  }
  const raw = await response.json()
  const { tabs } = decodePipelineSnapshot(raw)
  if (raw.tabs.some(t => t.rows.some(row => row.length !== 6))) throw Error('Unexpected source columns')
  console.log('Validated dashboard tabs', tabs.length)
  console.log('Snapshot SHA256', createHash('sha256').update(JSON.stringify(raw.tabs.map(t => [t.format, t.tab, t.rows]))).digest('hex'))
}
