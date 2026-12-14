import test from 'node:test'
import assert from 'node:assert/strict'
import { handleRequest } from './service.mjs'

const env = {
  STUDIO_ACCESS_TOKEN: 'x'.repeat(32), WM_TOKEN: 'windmill', WM_WORKSPACE: 'test',
  STUDIO_GOOGLE_CLIENT_ID_PATH: 'f/test/id', STUDIO_GOOGLE_CLIENT_SECRET_PATH: 'f/test/secret',
  STUDIO_GOOGLE_REFRESH_TOKEN_PATH: 'f/test/refresh', AMPCOREX_SF_ID: 'short', AMPCOREX_LF_ID: 'long',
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
    assert.equal(options.redirect, 'error')
    if (typeof url === 'string') {
      if (url === 'https://oauth2.googleapis.com/token') {
        assert.equal(options.body.get('refresh_token'), 'refresh')
        return Response.json({ access_token: 'google' })
      }
      assert.ok(url.startsWith('https://studio.ampcorex.com/api/w/test/variables/get_value/f/test/'))
      assert.equal(options.headers.Authorization, 'Bearer windmill')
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
