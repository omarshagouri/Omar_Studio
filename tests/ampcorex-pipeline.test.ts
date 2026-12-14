/// <reference types="node" />
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { analyzePipeline, consolidatePipelines, decodePipelineSnapshot, isPipelineStale, filterPipeline, pipelineKey, pipelineTabs, summarizePipeline, type PipelineTab, type PipelineFormat, type PipelineTabName } from '../src/features/ampcorex/pipeline.ts'

function tab(format: PipelineFormat, name: PipelineTabName, rows: unknown[][]): PipelineTab {
  return { format, tab: name, rows: [['ID', name === 'Scored' ? 'Topic' : 'Title', 'Date', 'Score', format === 'LF' && name === 'Thumbnail' ? 'Assembled' : 'Status', 'ignored', 'Cost usd'], ...rows.map(r => [...r.slice(0, 5), '', r[5]])] }
}
const row = (id: string, status: string, cost: unknown = '', title = 'Battery technology') => [id, title, '2026-12-14', 84, status, cost]
function through(format: PipelineFormat, id: string, last: number, finalStatus: string, cost: unknown): PipelineTab[] {
  return pipelineTabs.slice(0, last + 1).map((name, i) => tab(format, name, [row(id, i === last ? finalStatus : pipelineTabs[i + 1], i === last ? cost : 0.6)]))
}
test('canonicalizes historic ID ordering by format without confusing SF and LF', () => {
  assert.equal(pipelineKey('LF', 'AX-LF-011'), pipelineKey('LF', 'AX-011-LF'))
  assert.equal(pipelineKey('SF', 'AX-LF-011'), null)
  assert.notEqual(pipelineKey('SF', 'AX-011-SF'), pipelineKey('LF', 'AX-LF-011'))
})
test('uses deepest actual row and latest cumulative cost, not sum or maximum', () => {
  const input = through('SF', 'AX-096-SF', 4, 'Thumbnail', 0.190166525)
  const result = consolidatePipelines(input).records
  assert.equal(result.length, 1)
  assert.equal(result[0].stage, 'Thumbnail')
  assert.equal(result[0].state, 'active')
  assert.equal(result[0].costUsd, 0.190166525)
  assert.equal(result[0].nextAction, 'Visual Plan')
})
test('handles LF Thumbnail header and normalizes publication spelling', () => {
  const input = through('LF', 'AX-LF-011', 7, ' Puplished ', 1.46058475)
  input[4].rows[1][0] = 'AX-011-LF'
  input[4].rows[1][4] = 'Assembled'
  const [record] = consolidatePipelines(input).records
  assert.equal(record.state, 'published')
  assert.equal(record.status, 'Published')
  assert.equal(record.rawStatus, ' Puplished ')
  assert.equal(record.costUsd, 1.46058475)
})
test('missing later row, rejected or unknown statuses are flagged for review', () => {
  for (const [index, status] of [[6, 'Assembled'], [7, 'Not good '], [7, 'Mystery']] as const) {
    const [record] = consolidatePipelines(through('LF', 'AX-LF-008', index, status, '')).records
    assert.equal(record.state, 'review')
    assert.ok(record.issues.length)
    assert.equal(record.costUsd, 0.6)
  }
})
test('missing earlier rows and duplicate rows remain visible; excluded IDs stay absent', () => {
  const input = [tab('SF', 'Covered', [row('AX-095-SF', 'Done'), row('AX-095-SF', 'Published'), row('AX-091-SF', 'Done'), row('AX-092-SF', 'Done')])]
  const { records } = consolidatePipelines(input)
  assert.equal(records.length, 1)
  assert.equal(records[0].state, 'review')
  assert.ok(records[0].issues.some(x => x.includes('Duplicate')))
  assert.equal(records[0].costUsd, null)
})
test('keeps zero separate from missing; filters and summary buckets do not duplicate records', () => {
  const input = [tab('LF', 'Scored', [row('AX-LF-012', 'Wait', 0), row('AX-LF-013', 'Wait', '')])]
  const records = consolidatePipelines(input).records
  assert.equal(records.find(x => x.id === 'AX-LF-012')?.costUsd, 0)
  assert.equal(records.find(x => x.id === 'AX-LF-013')?.costUsd, null)
  assert.equal(filterPipeline(records, 'LF', 'waiting', 'battery 012').length, 1)
  assert.equal(filterPipeline(records, 'SF', 'all', '').length, 0)
  assert.deepEqual(summarizePipeline(records), { inProduction: 0, waiting: 2, readyForReview: 0, published: 0, needsReview: 0 })
})
test('normalizes Google Sheets serial dates and rejects invalid numeric costs', () => {
  const [record] = consolidatePipelines([tab('SF', 'Scored', [['AX-096-SF', 'Title', 46366, 77, 'Scored', 'bad']])]).records
  assert.equal(record.date, '2026-12-10')
  assert.equal(record.costUsd, null)
})

test('validates full snapshots and strips unrelated source columns before caching', () => {
  const tabs = (['SF', 'LF'] as const).flatMap(format => pipelineTabs.map(name => tab(format, name, [row(format === 'SF' ? 'AX-096-SF' : 'AX-LF-011', 'Wait')])))
  tabs[0].rows[1][5] = 'private extra field'
  const input = { syncedAt: '2026-12-14T10:00:00Z', tabs }
  const snapshot = decodePipelineSnapshot(input)
  assert.equal(snapshot.tabs.length, 16)
  assert.equal(snapshot.tabs[0].rows[1].length, 6)
  assert.ok(!JSON.stringify(snapshot).includes('private extra field'))
  assert.throws(() => decodePipelineSnapshot({ ...input, tabs: tabs.slice(1) }))
  assert.throws(() => decodePipelineSnapshot({ ...input, tabs: [...tabs.slice(1), tabs[1]] }))
  assert.throws(() => decodePipelineSnapshot({ ...input, syncedAt: 'invalid' }))
  assert.ok(!isPipelineStale(snapshot.syncedAt, Date.parse(snapshot.syncedAt) + 1000))
  assert.ok(isPipelineStale(snapshot.syncedAt, Date.parse(snapshot.syncedAt) + 300000))
})
test('prototype-like unexpected statuses are review records', () => {
  for (const status of ['constructor', 'toString', '__proto__']) {
    assert.equal(consolidatePipelines([tab('SF', 'Scored', [row('AX-096-SF', status)])]).records[0].state, 'review')
  }
})

test('analytics sums latest cumulative costs once per consolidated video and separates formats', () => {
  const { records } = consolidatePipelines([
    ...through('SF', 'AX-096-SF', 4, 'Thumbnail', 0.25),
    ...through('LF', 'AX-LF-011', 7, 'Published', 1.5),
  ])
  const a = analyzePipeline(records)
  assert.deepEqual(a.cost, { records: 2, known: 2, missing: 0, totalUsd: 1.75 })
  assert.deepEqual(a.formats, [
    { format: 'SF', records: 1, known: 1, missing: 0, totalUsd: 0.25 },
    { format: 'LF', records: 1, known: 1, missing: 0, totalUsd: 1.5 },
  ])
  assert.deepEqual(a.publishedCost, { records: 1, known: 1, missing: 0, totalUsd: 1.5 })
  assert.equal(a.unpublished, 1)
  assert.deepEqual(a.highestStages, ['Thumbnail'])
})
test('analytics distinguishes zero cost, missing cost and no records', () => {
  const { records } = consolidatePipelines([tab('SF', 'Scored', [
    row('AX-095-SF', 'Wait', 0), row('AX-096-SF', 'Wait', ''),
  ])])
  assert.deepEqual(analyzePipeline(records).cost, { records: 2, known: 1, missing: 1, totalUsd: 0 })
  assert.deepEqual(analyzePipeline(records.filter(record => record.costUsd === null)).cost,
    { records: 1, known: 0, missing: 1, totalUsd: null })
  const empty = analyzePipeline([])
  assert.equal(empty.cost.totalUsd, null)
  assert.equal(empty.unpublished, 0)
  assert.deepEqual(empty.highestStages, [])
})
test('analytics accounts for all unpublished states at the latest actual stage and excludes published', () => {
  const { records } = consolidatePipelines([
    ...through('SF', 'AX-093-SF', 0, 'Scored', 0),
    ...through('SF', 'AX-094-SF', 0, 'Wait', 0),
    ...through('SF', 'AX-095-SF', 7, 'Done', 1),
    ...through('LF', 'AX-LF-011', 7, 'Not good', 1),
    ...through('LF', 'AX-LF-012', 7, 'Published', 1),
  ])
  const a = analyzePipeline(records)
  assert.equal(a.unpublished, 4)
  assert.equal(a.stages.reduce((sum, stage) => sum + stage.total, 0), 4)
  assert.deepEqual(a.stages[0], { tab: 'Scored', stage: 'Research', total: 2, active: 1, waiting: 1, completed: 0, review: 0 })
  assert.deepEqual(a.stages[7], { tab: 'Covered', stage: 'Final Assembly', total: 2, active: 0, waiting: 0, completed: 1, review: 1 })
  assert.deepEqual(a.highestStages, ['Research', 'Final Assembly'])
})
test('analytics honors selected format and treats invalid or excluded records conservatively', () => {
  const { records } = consolidatePipelines([
    tab('SF', 'Scored', [row('AX-091-SF', 'Wait', 50), row('AX-093-SF', 'Wait', 'bad')]),
    tab('LF', 'Scored', [row('AX-LF-013', 'Wait', 0.125)]),
  ])
  const selected = filterPipeline(records, 'SF', 'all', '')
  const a = analyzePipeline(selected)
  assert.equal(a.cost.records, 1)
  assert.equal(a.cost.known, 0)
  assert.equal(a.cost.totalUsd, null)
  assert.equal(a.formats[1].records, 0)
})

test('dashboard drill-down selects actual stage and excludes published when requested', () => {
  const records = consolidatePipelines([
    ...through('SF', 'AX-093-SF', 7, 'Done', 1),
    ...through('SF', 'AX-094-SF', 7, 'Published', 1),
    ...through('LF', 'AX-LF-012', 0, 'Wait', 0),
  ]).records
  assert.deepEqual(filterPipeline(records, 'all', 'all', '', 'Covered', true).map(r => r.id), ['AX-093-SF'])
  assert.equal(filterPipeline(records, 'all', 'all', '', 'Covered').length, 2)
  assert.equal(filterPipeline(records, 'LF', 'waiting', '012', 'Scored', true).length, 1)
  assert.equal(filterPipeline(records, 'SF', 'published', '', 'Covered', true).length, 0)
})
