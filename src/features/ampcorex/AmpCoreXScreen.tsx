import { useMemo, useState } from 'react'
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native'
import { Action, Card, Label } from '../../ui/components'
import { Choice, ErrorText, Field } from '../../ui/Fields'
import { useStudioTheme, spacing } from '../../ui/theme'
import { analyzePipeline, consolidatePipelines, filterPipeline, pipelineStages, pipelineTabs, summarizePipeline, type PipelineFilter, type PipelineFormat, type PipelineRecord } from './pipeline'
import { usePipelineDashboard } from './usePipelineDashboard'
import { LocalPlanner } from './LocalPlanner'

const brand = { navy: '#0A1628', teal: '#00D4AA', white: '#FFFFFF', slate: '#8CA0B8', orange: '#FF7A3C' }
const filters = ['All', 'Active', 'Waiting', 'Completed', 'Published', 'Needs review'] as const
const filterMap: Record<typeof filters[number], PipelineFilter> = { All: 'all', Active: 'active', Waiting: 'waiting', Completed: 'completed', Published: 'published', 'Needs review': 'review' }
const formats = ['All', 'Short-form', 'Long-form'] as const
const formatMap: Record<typeof formats[number], PipelineFormat | 'all'> = { All: 'all', 'Short-form': 'SF', 'Long-form': 'LF' }
function VideoCard({ record }: { record: PipelineRecord }) {
  const { colors, isDark } = useStudioTheme()
  const problem = record.state === 'review'
  return <Card>
    <View style={styles.line}>
      <Text style={[styles.badge, { color: brand.navy, backgroundColor: brand.teal }]}>{record.format}</Text>
      <Label variant="caption" tone="muted">{record.id}</Label>
      <Label variant="caption" tone={problem ? 'danger' : 'accent'}>{record.status}</Label>
    </View>
    <Label variant="heading">{record.title}</Label>
    <Label>Stage: {pipelineStages[record.stageIndex]}</Label>
    <View accessibilityLabel={'Production progress: ' + record.observedTabs.length + ' of 8 recorded stages'} style={styles.progress}>
      {pipelineStages.map((stage, index) => {
        const seen = record.observedTabs.includes(pipelineTabs[index])
        const latest = index === record.stageIndex
        const color = latest && problem ? brand.orange : latest && record.state === 'waiting' ? brand.slate :
          seen ? (isDark ? brand.teal : '#087E68') : colors.border
        return <View key={stage} style={[styles.segment, { backgroundColor: color }]} />
      })}
    </View>
    <Label variant="caption" tone="muted">{record.observedTabs.length}/8 recorded stages · {record.date ?? 'Date unavailable'}</Label>
    <View style={styles.line}>
      <Label>Score: {record.score ?? 'Unavailable'}</Label>
      <Label>Cost: {record.costUsd === null ? 'Unavailable' : '$' + record.costUsd.toFixed(8).replace(/0+$/, '').replace(/\.$/, '')}</Label>
    </View>
    <Label>Next: {record.nextAction}</Label>
    {record.issues.map(issue => <Label key={issue} variant="caption" tone="danger">{issue}</Label>)}
  </Card>
}

function costLabel(value: number | null) {
  return value === null ? 'Unavailable' : ' {
  const { colors } = useStudioTheme()
  const [planner, setPlanner] = useState(false)
  const [showAnalytics, setShowAnalytics] = useState(false)
  const [format, setFormat] = useState<typeof formats[number]>('All')
  const [filter, setFilter] = useState<typeof filters[number]>('All')
  const [query, setQuery] = useState('')
  const live = usePipelineDashboard(!planner)
  const result = useMemo(() => live.snapshot ? consolidatePipelines(live.snapshot.tabs) : null, [live.snapshot])
  const records = result?.records ?? []
  const formatRecords = filterPipeline(records, formatMap[format], 'all', '')
  const summary = summarizePipeline(formatRecords)
  const visible = filterPipeline(records, formatMap[format], filterMap[filter], query)
  if (planner) return <LocalPlanner onBack={() => setPlanner(false)} />
  const status = !live.available ? 'Private iPhone only' : live.connectionStatus === 'loading' ? 'Restoring connection' :
    !live.connected ? 'Saved connection unavailable' : live.refreshing ? 'Synchronizing' :
    live.error ? (live.snapshot ? 'Refresh failed · cached data' : 'Connection failed') :
    live.stale ? 'Cached data · stale' : live.snapshot ? 'Connected' : 'Awaiting synchronization'
  return <ScrollView style={{ backgroundColor: colors.background }}
    contentContainerStyle={styles.screen} contentInsetAdjustmentBehavior="automatic"
    refreshControl={<RefreshControl refreshing={live.refreshing} onRefresh={live.refresh} tintColor={colors.accent} />}>
    <View style={styles.hero}>
      <Text style={styles.heroTitle} accessibilityRole="header">AmpCoreX</Text>
      <Text style={styles.heroSubtitle}>Production Dashboard</Text>
      <View style={styles.line}>
        <View style={[styles.dot, { backgroundColor: live.snapshot && !live.stale && !live.error ? brand.teal : brand.orange }]} />
        <Text style={styles.heroStatus}>{status}</Text>
      </View>
      <Text style={styles.heroStatus}>Last successful sync: {live.snapshot ? new Date(live.snapshot.syncedAt).toLocaleString() : 'Not synchronized'}</Text>
    </View>
    <Action title={live.refreshing ? 'Refreshing…' : 'Refresh production'} icon="refresh-outline" disabled={!live.connected || live.refreshing} onPress={live.refresh} />
    <ErrorText message={live.error} />
    {!live.connected && <Label tone="muted">{!live.available ? 'Production data is never displayed in public previews.' : 'Uses your existing saved backend connection. Check Settings if the connection is unavailable.'}</Label>}
    {live.stale && <Label tone="danger">Showing the last successful snapshot, not current production status.</Label>}
    <Card>
      <Choice label="Production format" choices={formats} value={format} onChange={setFormat} />
      <View style={styles.metrics}>
        {([['In production', summary.inProduction], ['Waiting', summary.waiting], ['Ready for review', summary.readyForReview], ['Published', summary.published]] as const).map(([name, value]) =>
          <View key={name} style={[styles.metric, { borderColor: colors.border, backgroundColor: colors.background }]}>
            <Text style={[styles.metricValue, { color: colors.text }]}>{result ? value : '—'}</Text>
            <Label variant="caption" tone="muted">{name}</Label>
          </View>)}
      </View>
      <Choice label="Production status" choices={filters} value={filter} onChange={setFilter} />
      <Field label="Search video ID, title or topic" value={query} onChange={setQuery} />
      {result && <Label variant="caption" tone="muted">{visible.length} of {formatRecords.length} videos · {summary.needsReview} require review</Label>}
    </Card>
    {result && <Action title={showAnalytics ? 'Hide production analytics' : 'View production analytics'} icon="stats-chart-outline" onPress={() => setShowAnalytics(value => !value)} />}
    {result && showAnalytics && <ProductionAnalytics records={formatRecords} format={formatMap[format]} />}
    {!!result?.warnings.length && <Card><Label variant="heading" tone="danger">Source warnings</Label>
      {result.warnings.map((warning, index) => <Label key={index} variant="caption" tone="danger">{warning}</Label>)}
    </Card>}
    {visible.map(record => <VideoCard key={record.key} record={record} />)}
    {result && !visible.length && <Label tone="muted">No matching production videos.</Label>}
    {!result && <Label tone="muted">No verified production snapshot is available yet.</Label>}
    <Action title="Open local planning records" icon="document-text-outline" onPress={() => setPlanner(true)} />
  </ScrollView>
}
const styles = StyleSheet.create({
  screen: { padding: spacing.lg, gap: spacing.md, width: '100%', maxWidth: 600, alignSelf: 'center' },
  hero: { padding: spacing.lg, gap: 8, borderRadius: 24, backgroundColor: brand.navy },
  heroTitle: { color: brand.teal, fontSize: 32, fontWeight: '700' },
  heroSubtitle: { color: brand.white, fontSize: 20, fontWeight: '600' },
  heroStatus: { color: brand.slate, fontSize: 14, flexShrink: 1 },
  line: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  badge: { fontSize: 13, fontWeight: '700', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 },
  metrics: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  metric: { flexBasis: '45%', flexGrow: 1, minHeight: 70, padding: 12, borderWidth: StyleSheet.hairlineWidth, borderRadius: 12 },
  metricValue: { fontSize: 26, fontWeight: '700', fontVariant: ['tabular-nums'] },
  analyticsRow: { borderBottomWidth: StyleSheet.hairlineWidth, paddingVertical: 6, gap: 4 },
  progress: { flexDirection: 'row', gap: 4 },
  segment: { flex: 1, height: 8, borderRadius: 4 },
})
 + value.toFixed(6).replace(/0+$/, '').replace(/\.$/, '')
}

function ProductionAnalytics({ records, format }: { records: PipelineRecord[]; format: PipelineFormat | 'all' }) {
  const { colors } = useStudioTheme()
  const analytics = useMemo(() => analyzePipeline(records), [records])
  const coverage = analytics.cost
  return <Card>
    <Label variant="heading">Production analytics</Label>
    <Label variant="caption" tone="muted">Current snapshot · selected format · independent of video search and status filters.</Label>
    <Label variant="heading">Recorded cumulative cost: {costLabel(coverage.totalUsd)}</Label>
    <Label>{coverage.known}/{coverage.records} videos have a recorded cost · {coverage.missing} missing</Label>
    <Label variant="caption" tone="muted">One latest valid cost per video. Missing values are excluded, not treated as zero. Not an accounting total.</Label>
    {analytics.formats.filter(item => format === 'all' || item.format === format).map(item =>
      <View key={item.format} style={[styles.analyticsRow, { borderColor: colors.border }]}>
        <Label>{item.format === 'SF' ? 'Short-form' : 'Long-form'} · {costLabel(item.totalUsd)}</Label>
        <Label variant="caption" tone="muted">{item.known}/{item.records} costs available</Label>
      </View>
    )}
    <Label>Published videos: {costLabel(analytics.publishedCost.totalUsd)} recorded cost</Label>
    <Label variant="caption" tone="muted">{analytics.publishedCost.known}/{analytics.publishedCost.records} published videos have cost data.</Label>
    <Label variant="heading">Unpublished workload · {analytics.unpublished}</Label>
    <Label variant="caption" tone="muted">By latest recorded stage, including waiting, completed and review items.</Label>
    {analytics.stages.map(stage =>
      <View key={stage.tab} style={[styles.analyticsRow, { borderColor: colors.border }]}>
        <View style={styles.line}>
          <Label>{stage.stage}: {stage.total}</Label>
        </View>
        {stage.total > 0 && <Label variant="caption" tone="muted">{stage.active} active · {stage.waiting} waiting · {stage.completed} completed · {stage.review} review</Label>}
      </View>
    )}
    <Label>{analytics.highestStages.length ? 'Largest workload: ' + analytics.highestStages.join(', ') : 'No unpublished workload.'}</Label>
    <Label variant="caption" tone="muted">Stage counts show queue concentration, not measured processing time or proven bottlenecks.</Label>
  </Card>
}

export function AmpCoreXScreen() {
  const { colors } = useStudioTheme()
  const [planner, setPlanner] = useState(false)
  const [format, setFormat] = useState<typeof formats[number]>('All')
  const [filter, setFilter] = useState<typeof filters[number]>('All')
  const [query, setQuery] = useState('')
  const live = usePipelineDashboard(!planner)
  const result = useMemo(() => live.snapshot ? consolidatePipelines(live.snapshot.tabs) : null, [live.snapshot])
  const records = result?.records ?? []
  const formatRecords = filterPipeline(records, formatMap[format], 'all', '')
  const summary = summarizePipeline(formatRecords)
  const visible = filterPipeline(records, formatMap[format], filterMap[filter], query)
  if (planner) return <LocalPlanner onBack={() => setPlanner(false)} />
  const status = !live.available ? 'Private iPhone only' : live.connectionStatus === 'loading' ? 'Restoring connection' :
    !live.connected ? 'Saved connection unavailable' : live.refreshing ? 'Synchronizing' :
    live.error ? (live.snapshot ? 'Refresh failed · cached data' : 'Connection failed') :
    live.stale ? 'Cached data · stale' : live.snapshot ? 'Connected' : 'Awaiting synchronization'
  return <ScrollView style={{ backgroundColor: colors.background }}
    contentContainerStyle={styles.screen} contentInsetAdjustmentBehavior="automatic"
    refreshControl={<RefreshControl refreshing={live.refreshing} onRefresh={live.refresh} tintColor={colors.accent} />}>
    <View style={styles.hero}>
      <Text style={styles.heroTitle} accessibilityRole="header">AmpCoreX</Text>
      <Text style={styles.heroSubtitle}>Production Dashboard</Text>
      <View style={styles.line}>
        <View style={[styles.dot, { backgroundColor: live.snapshot && !live.stale && !live.error ? brand.teal : brand.orange }]} />
        <Text style={styles.heroStatus}>{status}</Text>
      </View>
      <Text style={styles.heroStatus}>Last successful sync: {live.snapshot ? new Date(live.snapshot.syncedAt).toLocaleString() : 'Not synchronized'}</Text>
    </View>
    <Action title={live.refreshing ? 'Refreshing…' : 'Refresh production'} icon="refresh-outline" disabled={!live.connected || live.refreshing} onPress={live.refresh} />
    <ErrorText message={live.error} />
    {!live.connected && <Label tone="muted">{!live.available ? 'Production data is never displayed in public previews.' : 'Uses your existing saved backend connection. Check Settings if the connection is unavailable.'}</Label>}
    {live.stale && <Label tone="danger">Showing the last successful snapshot, not current production status.</Label>}
    <Card>
      <Choice label="Production format" choices={formats} value={format} onChange={setFormat} />
      <View style={styles.metrics}>
        {([['In production', summary.inProduction], ['Waiting', summary.waiting], ['Ready for review', summary.readyForReview], ['Published', summary.published]] as const).map(([name, value]) =>
          <View key={name} style={[styles.metric, { borderColor: colors.border, backgroundColor: colors.background }]}>
            <Text style={[styles.metricValue, { color: colors.text }]}>{result ? value : '—'}</Text>
            <Label variant="caption" tone="muted">{name}</Label>
          </View>)}
      </View>
      <Choice label="Production status" choices={filters} value={filter} onChange={setFilter} />
      <Field label="Search video ID, title or topic" value={query} onChange={setQuery} />
      {result && <Label variant="caption" tone="muted">{visible.length} of {formatRecords.length} videos · {summary.needsReview} require review</Label>}
    </Card>
    {!!result?.warnings.length && <Card><Label variant="heading" tone="danger">Source warnings</Label>
      {result.warnings.map((warning, index) => <Label key={index} variant="caption" tone="danger">{warning}</Label>)}
    </Card>}
    {visible.map(record => <VideoCard key={record.key} record={record} />)}
    {result && !visible.length && <Label tone="muted">No matching production videos.</Label>}
    {!result && <Label tone="muted">No verified production snapshot is available yet.</Label>}
    <Action title="Open local planning records" icon="document-text-outline" onPress={() => setPlanner(true)} />
  </ScrollView>
}
const styles = StyleSheet.create({
  screen: { padding: spacing.lg, gap: spacing.md, width: '100%', maxWidth: 600, alignSelf: 'center' },
  hero: { padding: spacing.lg, gap: 8, borderRadius: 24, backgroundColor: brand.navy },
  heroTitle: { color: brand.teal, fontSize: 32, fontWeight: '700' },
  heroSubtitle: { color: brand.white, fontSize: 20, fontWeight: '600' },
  heroStatus: { color: brand.slate, fontSize: 14, flexShrink: 1 },
  line: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  badge: { fontSize: 13, fontWeight: '700', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 },
  metrics: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  metric: { flexBasis: '45%', flexGrow: 1, minHeight: 70, padding: 12, borderWidth: StyleSheet.hairlineWidth, borderRadius: 12 },
  metricValue: { fontSize: 26, fontWeight: '700', fontVariant: ['tabular-nums'] },
  progress: { flexDirection: 'row', gap: 4 },
  segment: { flex: 1, height: 8, borderRadius: 4 },
})
