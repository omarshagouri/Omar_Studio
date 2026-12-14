// Pure, read-only production consolidation. No provider calls or sheet writes.
export const pipelineTabs = ['Scored', 'Scripted', 'Recorded', 'Metadata', 'Thumbnail', 'Visualized', 'Rendered', 'Covered'] as const
export const pipelineStages = ['Research', 'Script', 'Record', 'Metadata', 'Thumbnail', 'Visual Plan', 'Renderer', 'Final Assembly'] as const
export type PipelineTabName = typeof pipelineTabs[number]
export type PipelineFormat = 'SF' | 'LF'
export type PipelineState = 'active' | 'waiting' | 'completed' | 'published' | 'review'
export type PipelineFilter = 'all' | PipelineState
export type PipelineTab = { format: PipelineFormat; tab: PipelineTabName; rows: unknown[][] }
export type PipelineSnapshot = { syncedAt: string; tabs: PipelineTab[] }
export type PipelineRecord = {
  key: string
  id: string
  format: PipelineFormat
  title: string
  date: string | null
  score: number | null
  costUsd: number | null
  stage: PipelineTabName
  stageIndex: number
  status: string
  rawStatus: string
  state: PipelineState
  nextAction: string
  issues: string[]
  observedTabs: PipelineTabName[]
}
export type PipelineResult = { records: PipelineRecord[]; warnings: string[] }
type Observation = {
  id: string; format: PipelineFormat; tab: PipelineTabName; index: number
  title: string; date: string | null; score: number | null; cost: number | null; rawStatus: string
}
const excluded = new Set(['SF:91', 'SF:92'])
const trim = (value: unknown) => typeof value === 'string' ? value.trim() : typeof value === 'number' ? String(value) : ''
const normalize = (value: unknown) => trim(value).toLowerCase().replace(/\s+/g, ' ')
const numeric = (value: unknown): number | null => {
  if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return null
  const n = Number(value)
  return Number.isFinite(n) && n >= 0 ? n : null
}
function sheetDate(value: unknown): string | null {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 1 && value < 100000) {
    return new Date(Date.UTC(1899, 11, 30) + Math.floor(value) * 86400000).toISOString().slice(0, 10)
  }
  return trim(value) || null
}
export function pipelineKey(format: PipelineFormat, id: string): string | null {
  const value = id.trim().toUpperCase()
  const match = /^AX-(?:(SF|LF)-(\d+)|(\d+)-(SF|LF))$/.exec(value)
  if (!match || (match[1] ?? match[4]) !== format) return null
  const digits = (match[2] ?? match[3]).replace(/^0+(?=\d)/, '')
  return format + ':' + digits
}
const statusNames: Record<string, string> = {
  wait: 'Wait', scored: 'Scored', scripted: 'Scripted', recorded: 'Recorded',
  metadata: 'Metadata', thumbnail: 'Thumbnail', visualized: 'Visualized',
  rendered: 'Rendered', assembled: 'Assembled', done: 'Done',
  published: 'Published', puplished: 'Published', 'not good': 'Not good',
}
const statusStage: Record<string, number> = {
  Scored: 0, Scripted: 1, Recorded: 2, Metadata: 3, Thumbnail: 4,
  Visualized: 5, Rendered: 6, Assembled: 7, Done: 7, Published: 7,
}
const nextByStage = ['Script', 'Record', 'Metadata', 'Thumbnail', 'Visual Plan', 'Renderer', 'Final Assembly', 'Review and publish']
function readTab(source: PipelineTab, warnings: string[]): Observation[] {
  const index = pipelineTabs.indexOf(source.tab)
  if (index < 0 || !['SF', 'LF'].includes(source.format)) return []
  if (!Array.isArray(source.rows) || !source.rows.length || !Array.isArray(source.rows[0])) {
    warnings.push(source.format + ' ' + source.tab + ': missing header')
    return []
  }
  const headers = source.rows[0].map(normalize)
  const id = headers.indexOf('id')
  const title = headers.findIndex(x => x === 'title' || x === 'topic')
  const date = headers.indexOf('date')
  const score = headers.indexOf('score')
  const cost = headers.indexOf('cost usd')
  const status = headers.findIndex(x => x === 'status' || (source.format === 'LF' && source.tab === 'Thumbnail' && x === 'assembled'))
  if ([id, title, status].some(x => x < 0)) {
    warnings.push(source.format + ' ' + source.tab + ': required columns missing')
    return []
  }
  if (cost < 0) warnings.push(source.format + ' ' + source.tab + ': cost column missing')
  const observations: Observation[] = []
  for (const [rowIndex, row] of source.rows.slice(1).entries()) {
    if (!Array.isArray(row)) { warnings.push(source.format + ' ' + source.tab + ': invalid row ' + (rowIndex + 2)); continue }
    const videoId = trim(row[id])
    if (!videoId) {
      if (row.some(x => trim(x))) warnings.push(source.format + ' ' + source.tab + ': missing ID at row ' + (rowIndex + 2))
      continue
    }
    const rawStatus = typeof row[status] === 'string' ? row[status] : trim(row[status])
    observations.push({ id: videoId, format: source.format, tab: source.tab, index,
      title: trim(row[title]), date: sheetDate(row[date]), score: numeric(row[score]),
      cost: numeric(row[cost]), rawStatus })
  }
  return observations
}
export function consolidatePipelines(tabs: PipelineTab[]): PipelineResult {
  const warnings: string[] = []
  const groups = new Map<string, Observation[]>()
  const seenTabs = new Set<string>()
  for (const tab of tabs) {
    const tabKey = tab.format + ':' + tab.tab
    if (seenTabs.has(tabKey)) warnings.push('Duplicate source tab: ' + tabKey)
    seenTabs.add(tabKey)
    for (const row of readTab(tab, warnings)) {
      const key = pipelineKey(row.format, row.id) ?? row.format + ':invalid:' + row.id.toUpperCase()
      if (excluded.has(key)) continue
      const group = groups.get(key) ?? []
      group.push(row)
      groups.set(key, group)
    }
  }
  for (const format of ['SF', 'LF']) {
    for (const tab of pipelineTabs) if (!seenTabs.has(format + ':' + tab)) warnings.push('Missing source tab: ' + format + ' ' + tab)
  }
  const records = Array.from(groups, ([key, group]): PipelineRecord => {
    const rows = [...group].sort((a, b) => b.index - a.index)
    const latest = rows[0]
    const issues: string[] = []
    const observedTabs = pipelineTabs.filter(tab => rows.some(row => row.tab === tab))
    if (!pipelineKey(latest.format, latest.id)) issues.push('Unexpected video ID')
    for (const tab of observedTabs) if (rows.filter(row => row.tab === tab).length > 1) issues.push('Duplicate rows in ' + tab)
    const missing = pipelineTabs.slice(0, latest.index).filter(tab => !observedTabs.includes(tab))
    if (missing.length) issues.push('Missing earlier records: ' + missing.join(', '))
    const knownStatus = Object.hasOwn(statusNames, normalize(latest.rawStatus))
    const status = knownStatus ? statusNames[normalize(latest.rawStatus)] : (trim(latest.rawStatus) || 'Unknown')
    if (!knownStatus) issues.push('Unknown status: ' + status)
    if (status === 'Not good') issues.push('Marked Not good')
    const indicatedStage = Object.hasOwn(statusStage, status) ? statusStage[status] : undefined
    if (indicatedStage !== undefined && indicatedStage !== latest.index) {
      issues.push(indicatedStage > latest.index ? 'Status indicates a later stage without a matching downstream record' : 'Status is behind the latest recorded stage')
    }
    let state: PipelineState = 'active'
    if (issues.length) state = 'review'
    else if (status === 'Wait') state = 'waiting'
    else if (status === 'Published') state = 'published'
    else if (status === 'Done' || status === 'Assembled') state = 'completed'
    const nextAction = state === 'review' ? 'Review pipeline discrepancy' :
      state === 'waiting' ? 'Wait for production approval' : state === 'published' ? 'Published' :
      state === 'completed' ? 'Review and publish' : nextByStage[latest.index]
    return {
      key, id: latest.id, format: latest.format,
      title: rows.find(row => row.title)?.title ?? latest.id,
      date: rows.find(row => row.date !== null)?.date ?? null,
      score: rows.find(row => row.score !== null)?.score ?? null,
      costUsd: rows.find(row => row.cost !== null)?.cost ?? null,
      stage: latest.tab, stageIndex: latest.index, status, rawStatus: latest.rawStatus,
      state, nextAction, issues, observedTabs,
    }
  })
  const priority: Record<PipelineState, number> = { review: 0, active: 1, waiting: 2, completed: 3, published: 4 }
  records.sort((a, b) => priority[a.state] - priority[b.state] || b.stageIndex - a.stageIndex || (b.date ?? '').localeCompare(a.date ?? '') || a.key.localeCompare(b.key))
  return { records, warnings }
}
export function filterPipeline(records: PipelineRecord[], format: PipelineFormat | 'all', state: PipelineFilter, query: string, stage: PipelineTabName | 'all' = 'all', unpublished = false) {
  const terms = normalize(query).split(' ').filter(Boolean)
  return records.filter(record => (format === 'all' || record.format === format) &&
    (state === 'all' || record.state === state) &&
    (stage === 'all' || record.stage === stage) && (!unpublished || record.state !== 'published') &&
    terms.every(term => normalize([record.id, record.title, record.key].join(' ')).includes(term)))
}
export function summarizePipeline(records: PipelineRecord[]) {
  return {
    inProduction: records.filter(x => x.state === 'active').length,
    waiting: records.filter(x => x.state === 'waiting').length,
    readyForReview: records.filter(x => x.state === 'completed' || x.state === 'review').length,
    published: records.filter(x => x.state === 'published').length,
    needsReview: records.filter(x => x.state === 'review').length,
  }
}

// Only dashboard columns may be cached or consumed by the app.
export function decodePipelineSnapshot(value: unknown): PipelineSnapshot {
  if (!value || typeof value !== 'object') throw new Error('Invalid pipeline response.')
  const candidate = value as Partial<PipelineSnapshot>
  if (typeof candidate.syncedAt !== 'string' || !Number.isFinite(Date.parse(candidate.syncedAt)) ||
      !Array.isArray(candidate.tabs) || candidate.tabs.length !== 16) {
    throw new Error('The backend did not return both complete production pipelines.')
  }
  const seen = new Set<string>()
  const tabs = candidate.tabs.map(source => {
    if (!source || !['SF', 'LF'].includes(source.format) || !pipelineTabs.includes(source.tab) ||
        !Array.isArray(source.rows) || !source.rows.length || source.rows.length > 10000 ||
        !source.rows.every(row => Array.isArray(row) && row.length <= 200)) {
      throw new Error('Invalid pipeline tab data.')
    }
    const key = source.format + ':' + source.tab
    if (seen.has(key)) throw new Error('Duplicate pipeline source tab.')
    seen.add(key)
    const headers = source.rows[0].map(normalize)
    const indexes = [
      headers.indexOf('id'),
      headers.findIndex(h => h === 'title' || h === 'topic'),
      headers.indexOf('date'), headers.indexOf('score'),
      headers.findIndex(h => h === 'status' || (source.format === 'LF' && source.tab === 'Thumbnail' && h === 'assembled')),
      headers.indexOf('cost usd'),
    ]
    if (indexes.some(i => i < 0)) throw new Error('Missing dashboard columns: ' + key)
    return { format: source.format, tab: source.tab,
      rows: [['ID', 'Title', 'Date', 'Score', 'Status', 'Cost usd'],
        ...source.rows.slice(1).map(row => indexes.map(i => {
          const cell: unknown = row[i]
          return typeof cell === 'string' || typeof cell === 'number' ? cell : null
        }))] }
  })
  return { syncedAt: new Date(candidate.syncedAt).toISOString(), tabs }
}

export const pipelineStaleMs = 5 * 60 * 1000
export function isPipelineStale(syncedAt: string, now = Date.now()) {
  const time = Date.parse(syncedAt)
  return !Number.isFinite(time) || time > now + 60000 || now - time >= pipelineStaleMs
}

export type PipelineCostCoverage = {
  records: number
  known: number
  missing: number
  totalUsd: number | null
}

function costCoverage(records: PipelineRecord[]): PipelineCostCoverage {
  // Costs are already consolidated cumulative amounts; never sum source-stage rows.
  const known = records.flatMap(record =>
    record.costUsd !== null && Number.isFinite(record.costUsd) && record.costUsd >= 0 ? [record.costUsd] : [])
  return {
    records: records.length, known: known.length, missing: records.length - known.length,
    totalUsd: known.length ? known.reduce((sum, cost) => sum + cost, 0) : null,
  }
}

/** Snapshot analytics only: not a historical throughput or accounting report. */
export function analyzePipeline(records: PipelineRecord[]) {
  const unpublished = records.filter(record => record.state !== 'published')
  const stages = pipelineTabs.map((tab, index) => {
    const atStage = unpublished.filter(record => record.stage === tab)
    return {
      tab, stage: pipelineStages[index], total: atStage.length,
      active: atStage.filter(record => record.state === 'active').length,
      waiting: atStage.filter(record => record.state === 'waiting').length,
      completed: atStage.filter(record => record.state === 'completed').length,
      review: atStage.filter(record => record.state === 'review').length,
    }
  })
  const highest = Math.max(0, ...stages.map(stage => stage.total))
  return {
    cost: costCoverage(records),
    publishedCost: costCoverage(records.filter(record => record.state === 'published')),
    formats: (['SF', 'LF'] as const).map(format => ({
      format, ...costCoverage(records.filter(record => record.format === format)),
    })),
    unpublished: unpublished.length,
    stages,
    highestStages: highest > 0 ? stages.filter(stage => stage.total === highest).map(stage => stage.stage) : [],
  }
}
