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
