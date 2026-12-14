import { verifyDashboardIdentity } from './dashboard-identity.mjs'

const stages = ['Scored', 'Scripted', 'Recorded', 'Metadata', 'Thumbnail', 'Visualized', 'Rendered', 'Covered']
const costColumns = { SF: 'LJINJJKJ', LF: 'LIIPKIIJ' }

function check(condition) {
  if (!condition) throw new Error('Invalid pipeline source')
}

async function variable(env, read, name) {
  const url = 'https://studio.ampcorex.com/api/w/ampcorex/variables/get_value/f/ampcorex/config/credentials/studio_' + name
  const value = await read(url, { headers: { Authorization: 'Bearer ' + env.WM_TOKEN } })
  check(typeof value === 'string' && value.length)
  return value
}

async function googleToken(env, read) {
  const fields = ['client_id', 'client_secret', 'refresh_token']
  const credentials = await Promise.all(fields.map(async field => [field, await variable(env, read, 'google_' + field)]))
  const result = await read('https://oauth2.googleapis.com/token', {
    method: 'POST', body: new URLSearchParams([...credentials, ['grant_type', 'refresh_token']]),
  })
  check(typeof result.access_token === 'string' && result.access_token.length)
  return result.access_token
}

async function sheet(format, id, token, read) {
  const url = new URL('https://sheets.googleapis.com/v4/spreadsheets/' + id + '/values:batchGet')
  url.searchParams.set('valueRenderOption', 'UNFORMATTED_VALUE')
  for (const [index, stage] of stages.entries()) {
    const column = costColumns[format][index]
    url.searchParams.append('ranges', stage + '!A:E')
    url.searchParams.append('ranges', stage + '!' + column + ':' + column)
  }
  const { spreadsheetId, valueRanges } = await read(url, { headers: { Authorization: 'Bearer ' + token } })
  check(spreadsheetId === id && Array.isArray(valueRanges) && valueRanges.length === 16)
  return stages.map((tab, i) => {
    function values(offset, width) {
      const range = valueRanges[2 * i + offset]
      check(range.range.split('!')[0].replaceAll("'", '') === tab)
      check(Array.isArray(range.values) && range.values.length && range.values.length <= 10000 &&
        range.values.every(row => Array.isArray(row) && row.length <= width &&
          row.every(cell => cell == null || ['string', 'number'].includes(typeof cell))))
      return range.values
    }
    const data = values(0, 5)
    const costs = values(1, 1)
    const headers = [...data[0], ...costs[0]].map(cell => String(cell).trim().toLowerCase().replace(/\s+/g, ' '))
    check(headers.length === 6 && headers[0] === 'id' && ['title', 'topic'].includes(headers[1]) &&
      headers[2] === 'date' && headers[3] === 'score' && headers[5] === 'cost usd' &&
      (headers[4] === 'status' || (format === 'LF' && tab === 'Thumbnail' && headers[4] === 'assembled')))
    check(costs.length <= data.length)
    const rows = data.map((row, index) => [...Array.from({ length: 5 }, (_, j) => row[j] ?? null), costs[index]?.[0] ?? null])
    return { format, tab, rows }
  })
}

export async function pipelines(request, authorized, env, provider) {
  const trace = {}
  const reply = (body, status) => Response.json(body, { status, headers: {
    ...(status >= 400 && trace.stage ? { 'x-dashboard-check': trace.stage } : {}),
    'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff',
  } })
  if (!authorized && request.method === 'GET') {
    const token = request.headers.get('authorization')?.match(/^Bearer ([^ ]+)$/)?.[1]
    authorized = await verifyDashboardIdentity(token, provider, trace)
  }
  if (!authorized) return reply({ error: 'Unauthorized' }, 401)
  if (request.method !== 'GET') return reply({ error: 'Method not allowed' }, 405)
  if (!env.WM_TOKEN) return reply({ error: 'Sources unavailable' }, 503)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 17000)
  async function read(url, options) {
    const response = await provider(url, { ...options, redirect: 'manual', signal: controller.signal })
    check(response.ok)
    return response.json()
  }
  try {
    trace.stage = 'sources'
    const ids = await Promise.all(['sf_pipeline_id', 'lf_pipeline_id'].map(name => variable(env, read, name)))
    check(ids[0] !== ids[1] && ids.every(id => /^[\w-]+$/.test(id)))
    trace.stage = 'google-auth'
    const token = await googleToken(env, read)
    trace.stage = 'sheets'
    const sources = await Promise.all([sheet('SF', ids[0], token, read), sheet('LF', ids[1], token, read)])
    return reply({ syncedAt: new Date().toISOString(), tabs: sources.flat() }, 200)
  } catch {
    return reply({ error: 'Production data unavailable' }, 502)
  } finally {
    clearTimeout(timer)
    controller.abort()
  }
}
