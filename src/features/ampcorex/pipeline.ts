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
    const status = statusNames[normalize(latest.rawStatus)] ?? (trim(latest.rawStatus) || 'Unknown')
    if (!statusNames[normalize(latest.rawStatus)]) issues.push('Unknown status: ' + status)
    if (status === 'Not good') issues.push('Marked Not good')
    const indicatedStage = statusStage[status]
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
export function filterPipeline(records: PipelineRecord[], format: PipelineFormat | 'all', state: PipelineFilter, query: string) {
  const terms = normalize(query).split(' ').filter(Boolean)
  return records.filter(record => (format === 'all' || record.format === format) &&
    (state === 'all' || record.state === state) &&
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
