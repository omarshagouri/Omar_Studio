import { Buffer } from 'node:buffer'
import test from 'node:test'
import assert from 'node:assert/strict'
import { handleRequest } from './service.mjs'

const env = {
  STUDIO_ACCESS_TOKEN: 'x'.repeat(32), WM_TOKEN: 'windmill',
}
function call(provider, method = 'GET', token = env.STUDIO_ACCESS_TOKEN) {
  return handleRequest(new Request('https://example.org/v1/ampcorex/pipelines', {
    method, headers: { Authorization: 'Bearer ' + token },
  }), env, provider)
}

test('authenticate and enforce GET before provider access', async () => {
  let count = 0
  const provider = () => { count++ }
  assert.equal((await call(provider, 'GET', 'wrong')).status, 401)
  assert.equal((await call(provider, 'POST')).status, 405)
  assert.equal(count, 0)
})

function mock(change = () => {}) {
  return async (url, options) => {
    assert.equal(options.redirect, 'manual')
    if (typeof url === 'string') {
      if (url === 'https://oauth2.googleapis.com/token') {
        for (const key of ['client_id', 'client_secret', 'refresh_token']) {
          assert.equal(options.body.get(key), 'studio_google_' + key)
        }
        return Response.json({ access_token: 'google' })
      }
      assert.ok(url.startsWith('https://studio.ampcorex.com/api/w/ampcorex/variables/get_value/f/ampcorex/config/credentials/'))
      assert.equal(options.headers.Authorization, 'Bearer windmill')
      if (url.endsWith('/studio_sf_pipeline_id')) return Response.json('short')
      if (url.endsWith('/studio_lf_pipeline_id')) return Response.json('long')
      return Response.json(url.split('/').pop())
    }
    assert.equal(url.hostname, 'sheets.googleapis.com')
    assert.equal(options.headers.Authorization, 'Bearer google')
    assert.equal(options.method ?? 'GET', 'GET')
    const spreadsheetId = url.pathname.split('/')[3]
    const ranges = url.searchParams.getAll('ranges')
    assert.equal(ranges[7], spreadsheetId === 'short' ? 'Metadata!N:N' : 'Metadata!P:P')
    const valueRanges = ranges.map((range, i) => ({ range, values: i % 2 ? [['Cost usd'], [0]] :
      [['ID', 'Topic', 'Date', 'Score', spreadsheetId === 'long' && i === 8 ? 'Assembled' : 'status'],
        ['a', 'Title', 45000, 0, 'Puplished'], ['b']] }))
    if (spreadsheetId === 'long') change(valueRanges)
    return Response.json({ spreadsheetId, valueRanges })
  }
}

test('read both sheets privately and preserve zero, raw status and absent cost', async () => {
  const response = await call(mock())
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('cache-control'), 'private, no-store')
  assert.equal(response.headers.get('access-control-allow-origin'), null)
  const { syncedAt, tabs } = await response.json()
  assert.equal(new Date(syncedAt).toISOString(), syncedAt)
  assert.equal(tabs.length, 16)
  assert.deepEqual(tabs[0].rows[1], ['a', 'Title', 45000, 0, 'Puplished', 0])
  assert.deepEqual(tabs[15].rows[2], ['b', null, null, null, null, null])
})

test('reject partial or malformed LF data without exposing upstream errors', async () => {
  for (const change of [ranges => ranges.pop(), ranges => { ranges[7].values = [['private']] },
    () => { throw Error('private') }]) {
    const response = await call(mock(change))
    assert.equal(response.status, 502)
    assert.deepEqual(await response.json(), { error: 'Production data unavailable' })
  }
})

test('GitHub identity is signed, short-lived and restricted to the dashboard workflow GET', async () => {
  const { generateKeyPairSync, sign } = await import('node:crypto')
  const { audience } = await import('./dashboard-identity.mjs')
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const key = { ...publicKey.export({ format: 'jwk' }), use: 'sig', kid: 'test' }
  const now = Math.floor(Date.now() / 1000)
  const ref = 'refs/heads/feat/ampcorex-live-dashboard'
  const repository = 'omarshagouri/Omar_Studio'
  const claims = {
    iss: 'https://token.actions.githubusercontent.com', aud: audience, repository, ref,
    repository_id: '1462857800', repository_owner_id: '54631368', event_name: 'push',
    sub: 'repo:omarshagouri@54631368/Omar_Studio@1462857800:ref:' + ref, sha: 'a'.repeat(40), workflow_sha: 'a'.repeat(40),
    workflow_ref: repository + '/.github/workflows/ampcorex-pages-check.yml@' + ref,
    iat: now, nbf: now - 10, exp: now + 300,
  }
  function jwt(changes) {
    const data = [{ alg: 'RS256', kid: key.kid }, { ...claims, ...changes }]
      .map(obj => Buffer.from(JSON.stringify(obj)).toString('base64url')).join('.')
    return data + '.' + sign('sha256', Buffer.from(data), privateKey).toString('base64url')
  }
  const provider = (url, options) => url === 'https://token.actions.githubusercontent.com/.well-known/jwks'
    ? Response.json({ keys: [key] }) : mock()(url, options)
  const token = jwt({})
  assert.equal((await call(provider, 'GET', token)).status, 200)
  for (const changes of [{ aud: 'other' }, { ref: 'refs/heads/main' }, { exp: now - 1 },
    { workflow_ref: 'other' }, { repository_id: '123' }, { event_name: 'pull_request' }]) {
    assert.equal((await call(provider, 'GET', jwt(changes))).status, 401)
  }
  assert.equal((await call(provider, 'GET', token.slice(0, -10) + 'aaaa')).status, 401)
  assert.equal((await call(provider, 'POST', token)).status, 401)
  const meeting = new Request('https://example.org/v1/meeting-email-recipient', { headers: { Authorization: 'Bearer ' + token } })
  assert.equal((await handleRequest(meeting, env, provider)).status, 401)
})
