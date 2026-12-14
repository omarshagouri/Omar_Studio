import test from 'node:test'
import assert from 'node:assert/strict'
import { handleRequest } from './service.mjs'
const env = { STUDIO_ACCESS_TOKEN: 'x'.repeat(32), WM_TOKEN: 'provider-secret' }
const sf = 'f/ampcorex/Short_Form/'
const lf = 'f/ampcorex/Long_form/'
const call = (provider, method = 'GET', token = env.STUDIO_ACCESS_TOKEN) => handleRequest(new Request('https://example.org/v1/ampcorex/agents', { method, headers: { Authorization: 'Bearer ' + token } }), env, provider)
function mock({ denyScripts = false, denyJobs = false } = {}) {
  return async (url, options) => {
    assert.equal(url.origin, 'https://studio.ampcorex.com')
    assert.equal(options.method, 'GET')
    assert.equal(options.redirect, 'manual')
    assert.equal(options.headers.Authorization, 'Bearer provider-secret')
    const prefix = url.searchParams.get('path_start') ?? url.searchParams.get('script_path_start')
    assert.ok([sf, lf].includes(prefix))
    if (url.pathname.endsWith('/scripts/list')) {
      if (denyScripts) return new Response('secret', { status: 403 })
      return Response.json([{ path: prefix + 'agent', summary: '1_agent_not_used', language: 'bun', content: 'secret-code' }, { path: 'f/other/private', summary: 'private' }])
    }
    assert.ok(url.pathname.endsWith('/jobs/list'))
    if (denyJobs) return new Response('secret', { status: 403 })
    return Response.json([
      { script_path: prefix + 'agent', scheduled_for: '2027-01-01', created_at: '2026-12-14T11:00:00Z', type: 'QueuedJob' },
      { script_path: prefix + 'agent', success: true, created_at: '2026-12-14T10:00:00Z', args: { secret: 'hidden' } },
      { script_path: prefix + 'agent', success: false, created_at: '2026-12-13T10:00:00Z', result: 'private' },
    ])
  }
}
test('agents endpoint denies anonymous and write methods without upstream calls', async () => {
  const provider = () => assert.fail('Unexpected provider access')
  assert.equal((await call(provider, 'GET', 'wrong')).status, 401)
  assert.equal((await call(provider, 'POST')).status, 405)
})
test('agent metadata is private and allowlisted; latest executed result excludes scheduled jobs', async () => {
  const res = await call(mock())
  assert.equal(res.status, 200)
  assert.equal(res.headers.get('cache-control'), 'private, no-store')
  assert.equal(res.headers.get('access-control-allow-origin'), null)
  const data = await res.json()
  assert.equal(data.formats.length, 2)
  for (const group of data.formats) {
    assert.equal(group.agents.length, 1)
    assert.equal(group.agents[0].notUsed, true)
    assert.equal(group.agents[0].lastRun.status, 'Success')
    assert.equal(group.runsAvailable, true)
  }
  assert.ok(!/secret|private|hidden/.test(JSON.stringify(data)))
})
test('denied run history is distinguished from zero; denied inventory fails safely', async () => {
  const res = await call(mock({ denyJobs: true }))
  assert.equal(res.status, 200)
  const data = await res.json()
  assert.ok(data.formats.every(g => !g.runsAvailable && g.agents[0].lastRun === null))
  const denied = await call(mock({ denyScripts: true }))
  assert.equal(denied.status, 502)
  assert.ok(!(await denied.text()).includes('secret'))
})

test('tagged release identity only authorizes its exact read-only audience', async () => {
  const { generateKeyPairSync, sign } = await import('node:crypto')
  const { Buffer } = await import('node:buffer')
  const { agentsAudience, audience } = await import('./dashboard-identity.mjs')
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const key = { ...publicKey.export({ format: 'jwk' }), kid: 'test-release', use: 'sig' }
  const ref = 'refs/tags/backend-agents-v0.3.11-fix1'
  const repo = 'omarshagouri/Omar_Studio'
  const now = Math.floor(Date.now() / 1000)
  const claims = { iss: 'https://token.actions.githubusercontent.com', aud: agentsAudience, repository: repo,
    repository_id: '1462857800', repository_owner_id: '54631368', event_name: 'push', ref,
    sub: 'repo:omarshagouri@54631368/Omar_Studio@1462857800:ref:' + ref, sha: 'b'.repeat(40), workflow_sha: 'b'.repeat(40),
    workflow_ref: repo + '/.github/workflows/ampcorex-agents-release.yml@' + ref,
    iat: now, nbf: now - 10, exp: now + 300 }
  function token(changes = {}) {
    const data = [{ alg: 'RS256', kid: key.kid }, { ...claims, ...changes }].map(value => Buffer.from(JSON.stringify(value)).toString('base64url')).join('.')
    return data + '.' + sign('sha256', Buffer.from(data), privateKey).toString('base64url')
  }
  const provider = (url, options) => url === 'https://token.actions.githubusercontent.com/.well-known/jwks' ? Response.json({ keys: [key] }) : mock()(url, options)
  assert.equal((await call(provider, 'GET', token())).status, 200)
  for (const changes of [{ aud: audience }, { ref: 'refs/tags/backend-agents-v0.3.12' }, { workflow_ref: 'other' }, { event_name: 'workflow_dispatch' }, { repository_id: '0' }]) {
    assert.equal((await call(provider, 'GET', token(changes))).status, 401)
  }
  assert.equal((await call(provider, 'POST', token())).status, 401)
  const other = new Request('https://example.org/v1/meeting-email-recipient', { headers: { Authorization: 'Bearer ' + token() } })
  assert.equal((await handleRequest(other, env, provider)).status, 401)
})

test('combined jobs list can return 100 completed plus 8 queued records', async () => {
  const provider = async (url, options) => {
    if (url.pathname.endsWith('/scripts/list')) return mock()(url, options)
    assert.equal(url.pathname.endsWith('/jobs/list'), true)
    assert.equal(url.searchParams.get('per_page'), '100')
    const prefix = url.searchParams.get('script_path_start')
    const jobs = Array.from({length: 100}, (_, i) => ({
      script_path: prefix + 'agent', success: true, created_at: new Date(Date.UTC(2026, 11, 14, 10, 0, i)).toISOString()
    }))
    const queued = Array.from({length: 8}, () => ({script_path: prefix + 'agent', type: 'QueuedJob', created_at: '2026-12-15T00:00:00Z'}))
    return Response.json([...queued, ...jobs])
  }
  const response = await call(provider)
  assert.equal(response.status, 200)
  const data = await response.json()
  for (const group of data.formats) {
    assert.equal(group.runsAvailable, true)
    assert.equal(group.agents[0].lastRun.status, 'Success')
    assert.equal(group.agents[0].lastRun.createdAt, '2026-12-14T10:01:39.000Z')
  }
})
test('oversized combined responses and script inventories remain bounded', async () => {
  const provider = async (url, options) => url.pathname.endsWith('/jobs/list')
    ? Response.json(Array.from({length: 201}, () => ({}))) : mock()(url, options)
  const response = await call(provider)
  assert.equal(response.status, 200)
  assert.ok((await response.json()).formats.every(group => !group.runsAvailable))
  const scripts = async (url, options) => url.pathname.endsWith('/scripts/list')
    ? Response.json(Array.from({length: 101}, () => ({}))) : mock()(url, options)
  assert.equal((await call(scripts)).status, 502)
})
