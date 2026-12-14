import { agentsAudience, verifyDashboardIdentity } from './dashboard-identity.mjs'

const root = 'https://studio.ampcorex.com/api/w/ampcorex/'
const groups = [['SF', 'f/ampcorex/Short_Form/'], ['LF', 'f/ampcorex/Long_form/']]
const allowedPath = /^f\/ampcorex\/(Short_Form|Long_form)\/[A-Za-z0-9_/-]+$/
const text = (value, limit) => typeof value === 'string' ? value.slice(0, limit) : ''
const time = value => typeof value === 'string' && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null
const pathOk = (path, prefix) => typeof path === 'string' && path.startsWith(prefix) && allowedPath.test(path) && path.length <= 200

function latestRuns(jobs, prefix) {
  const recent = new Map()
  for (const job of jobs) {
    const path = job?.script_path ?? job?.path
    if (!pathOk(path, prefix)) continue
    const status = job.canceled === true ? 'Canceled' : job.success === true ? 'Success' :
      job.success === false ? 'Failed' : job.running === true ? 'Running' : null
    const createdAt = time(job.created_at)
    if (!status || !createdAt) continue // queued future jobs are not observed execution outcomes
    const previous = recent.get(path)
    if (previous && previous.createdAt >= createdAt) continue
    recent.set(path, { status, createdAt })
  }
  return recent
}

export async function agents(request, authorized, env, provider) {
  const reply = (body, status = 200) => Response.json(body, { status, headers: {
    'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff',
  } })
  if (!authorized && request.method === 'GET') {
    const token = request.headers.get('authorization')?.match(/^Bearer ([^ ]+)$/)?.[1]
    authorized = await verifyDashboardIdentity(token, provider, {}, agentsAudience)
  }
  if (!authorized) return reply({ error: 'Unauthorized' }, 401)
  if (request.method !== 'GET') return reply({ error: 'Method not allowed' }, 405)
  if (!env.WM_TOKEN) return reply({ error: 'Agent source unavailable' }, 503)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 15000)
  async function read(endpoint, key, prefix) {
    try {
      const url = new URL(root + endpoint)
      url.searchParams.set(key, prefix)
      url.searchParams.set('per_page', '100')
      const result = await provider(url, { method: 'GET', headers: { Authorization: 'Bearer ' + env.WM_TOKEN, Accept: 'application/json' },
        signal: controller.signal, redirect: 'manual' })
      if (!result.ok) return null
      const value = await result.json()
      // Combined jobs/list applies its page size separately to completed and queued jobs.
      // Accept the combined bounded response; script inventory retains its original cap.
      const maxRows = endpoint === 'jobs/list' ? 200 : 100
      return Array.isArray(value) && value.length <= maxRows ? value : null
    } catch { return null }
  }
  try {
    const formats = await Promise.all(groups.map(async ([format, prefix]) => {
      const [scripts, jobs] = await Promise.all([read('scripts/list', 'path_start', prefix), read('jobs/list', 'script_path_start', prefix)])
      const recent = latestRuns(jobs ?? [], prefix)
      const unique = new Map()
      for (const script of scripts ?? []) {
        if (!pathOk(script?.path, prefix) || script.archived === true || script.is_archived === true || script.is_draft === true) continue
        const summary = text(script.summary, 160)
        unique.set(script.path, {
          path: script.path, name: (summary.trim() || script.path.split('/').pop()).replace(/_/g, ' ').slice(0, 160),
          language: text(script.language, 32), notUsed: /not_used/i.test(summary),
          lastRun: recent.get(script.path) ?? null,
        })
      }
      return { format, agents: scripts === null ? null : [...unique.values()].sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true })),
        inventoryLimited: scripts?.length === 100, runsAvailable: jobs !== null }
    }))
    if (formats.every(group => group.agents === null)) return reply({ error: 'Agent inventory unavailable. Windmill read permission may be missing.' }, 502)
    return reply({ syncedAt: new Date().toISOString(), formats })
  } finally {
    clearTimeout(timer)
    controller.abort()
  }
}
