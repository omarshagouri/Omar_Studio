import { audience, verifyDashboardIdentity } from './dashboard-identity.mjs'
import { decodePipelineSnapshot } from '../src/features/ampcorex/pipeline.ts'

const url = new URL(process.env.ACTIONS_ID_TOKEN_REQUEST_URL)
url.searchParams.set('audience', audience)
const options = token => ({ headers: { Authorization: 'Bearer ' + token }, redirect: 'error', signal: AbortSignal.timeout(25000) })
const identity = await fetch(url, options(process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN))
if (!identity.ok) throw Error('Identity request failed')
const { value } = await identity.json()
if (!await verifyDashboardIdentity(value)) throw Error('Workflow identity rejected')
console.log('Verified GitHub signature, workflow scope and expiry')
if (!process.argv.includes('--identity-only')) {
  const response = await fetch(audience, options(value))
  if (!response.ok) throw Error('Dashboard HTTP ' + response.status)
  if (response.headers.has('access-control-allow-origin') || response.headers.get('cache-control') !== 'private, no-store') {
    throw Error('Unexpected response policy')
  }
  const raw = await response.json()
  const { tabs } = decodePipelineSnapshot(raw)
  if (raw.tabs.some(t => t.rows.some(row => row.length !== 6))) throw Error('Unexpected source columns')
  console.log('Validated dashboard tabs', tabs.length)
}
