import { useMemo, useState, type ReactNode } from 'react'
import { Linking, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native'
import Ionicons from '@expo/vector-icons/Ionicons'
import { useStudioTheme } from '../../ui/theme'
import { analyzePipeline, consolidatePipelines, filterPipeline, pipelineStages, pipelineTabs, summarizePipeline, type PipelineFilter, type PipelineFormat, type PipelineRecord, type PipelineTabName } from './pipeline'
import { usePipelineDashboard } from './usePipelineDashboard'
import { LocalPlanner } from './LocalPlanner'
import { agentScriptUrl, filterAgents, operatorDashboardUrl, type AgentGroup, type AgentRecord } from './agents'
import { useAgentDashboard } from './useAgentDashboard'

const brand = { navy: '#0A1628', teal: '#00D4AA', white: '#FFFFFF', slate: '#8CA0B8', orange: '#FF7A3C' }
const palette = {
  dark: { bg: brand.navy, panel: '#142440', inset: '#101F36', border: '#30435E', text: '#FFFFFF', muted: '#B5C6DA', accent: brand.teal, accentBg: '#113D40', amber: '#FFC08B', amberBg: '#42302B', red: '#FF9B9B', redBg: '#402334', blue: '#9EC9FF', blueBg: '#203C5D', track: '#30435E' },
  light: { bg: '#F1F5F9', panel: '#FFFFFF', inset: '#F1F5F9', border: '#CFD9E5', text: '#142440', muted: '#475B72', accent: '#006C58', accentBg: '#D9F5ED', amber: '#915018', amberBg: '#FFF0D9', red: '#A52E42', redBg: '#FCE8EB', blue: '#245B96', blueBg: '#E5EFFD', track: '#DFE7F0' },
}
type Colors = typeof palette.dark
const sections = ['Overview', 'Videos', 'Agents'] as const
type Section = typeof sections[number]
const formats = ['All', 'Short-form', 'Long-form'] as const
type FormatChoice = typeof formats[number]
const formatMap: Record<FormatChoice, PipelineFormat | 'all'> = { All: 'all', 'Short-form': 'SF', 'Long-form': 'LF' }
const filters = ['All', 'Active', 'Waiting', 'Completed', 'Published', 'Needs review'] as const
type FilterChoice = typeof filters[number]
const filterMap: Record<FilterChoice, PipelineFilter> = { All: 'all', Active: 'active', Waiting: 'waiting', Completed: 'completed', Published: 'published', 'Needs review': 'review' }
type StageChoice = PipelineTabName | 'all'

function stateColor(state: PipelineRecord['state'], c: Colors) {
  if (state === 'review') return { fg: c.red, bg: c.redBg }
  if (state === 'waiting') return { fg: c.amber, bg: c.amberBg }
  if (state === 'completed' || state === 'published') return { fg: c.accent, bg: c.accentBg }
  return { fg: c.blue, bg: c.blueBg }
}
function Panel({ c, children }: { c: Colors; children: ReactNode }) {
  return <View style={[styles.panel, { backgroundColor: c.panel, borderColor: c.border }]}>{children}</View>
}
function Copy({ c, children, muted = false, bold = false }: { c: Colors; children: ReactNode; muted?: boolean; bold?: boolean }) {
  return <Text style={[styles.copy, { color: muted ? c.muted : c.text }, bold && styles.bold]}>{children}</Text>
}
function Heading({ c, children }: { c: Colors; children: ReactNode }) {
  return <Text accessibilityRole="header" style={[styles.heading, { color: c.text }]}>{children}</Text>
}
function Segment<T extends string>({ c, label, items, value, onChange }: { c: Colors; label: string; items: readonly T[]; value: T; onChange: (value: T) => void }) {
  return <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.wrap}>
    {items.map(item => <Pressable key={item} accessibilityRole="radio" accessibilityLabel={label + ': ' + item} accessibilityState={{ checked: value === item }}
      onPress={() => onChange(item)} style={({ pressed }) => [styles.chip, { backgroundColor: value === item ? c.accentBg : c.panel, borderColor: value === item ? c.accent : c.border, opacity: pressed ? 0.75 : 1 }]}>
      <Text style={[styles.chipText, { color: value === item ? c.accent : c.text }]}>{item}</Text>
    </Pressable>)}
  </View>
}
function LinkButton({ c, title, onPress }: { c: Colors; title: string; onPress: () => void }) {
  return <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.link, { opacity: pressed ? 0.65 : 1 }]}>
    <Text style={[styles.linkText, { color: c.accent }]}>{title}</Text>
    <Ionicons accessible={false} name="chevron-forward" size={15} color={c.accent} />
  </Pressable>
}
function VideoCard({ c, record }: { c: Colors; record: PipelineRecord }) {
  const [expanded, setExpanded] = useState(false)
  const tone = stateColor(record.state, c)
  return <View style={[styles.video, { backgroundColor: c.panel, borderColor: c.border }]}>
    <Pressable accessibilityRole="button" accessibilityState={{ expanded }} accessibilityLabel={record.id + ', ' + record.title + ', ' + record.status + ', ' + (expanded ? 'Collapse details' : 'Expand details')}
      onPress={() => setExpanded(value => !value)} style={({ pressed }) => [styles.videoButton, { opacity: pressed ? 0.8 : 1 }]}>
      <View style={styles.row}>
        <Text style={[styles.format, { color: c.accent, backgroundColor: c.accentBg }]}>{record.format}</Text>
        <Text style={[styles.caption, styles.flex, { color: c.muted }]}>{record.id}</Text>
        <View style={[styles.pill, { backgroundColor: tone.bg }]}><Text style={[styles.pillText, { color: tone.fg }]}>{record.status}</Text></View>
        <Ionicons accessible={false} name={expanded ? 'chevron-up' : 'chevron-down'} size={18} color={c.muted} />
      </View>
      <Text style={[styles.videoTitle, { color: c.text }]}>{record.title}</Text>
      <View style={styles.rowWrap}>
        <Text style={[styles.caption, styles.flex, { color: c.muted }]}>{pipelineStages[record.stageIndex]} · {record.observedTabs.length}/8</Text>

      </View>
      <View accessibilityLabel={'Production progress: ' + record.observedTabs.length + ' of 8 recorded stages'} style={styles.progress}>
        {pipelineTabs.map((tab, index) => <View key={tab} style={[styles.progressSegment, { backgroundColor: record.observedTabs.includes(tab) ? (index === record.stageIndex ? tone.fg : c.accent) : c.track }]} />)}
      </View>
      <Text style={[styles.caption, { color: record.state === 'review' ? c.red : c.muted }]}>Next: {record.nextAction}</Text>
    </Pressable>
    {expanded && <View style={[styles.detail, { borderColor: c.border }]}>
      <Copy c={c}>Date: {record.date ?? 'Unavailable'} · Score: {record.score ?? 'Unavailable'}</Copy>
      <Copy c={c} muted>Recorded status: {record.rawStatus || 'Unavailable'}</Copy>
      {pipelineTabs.map((tab, index) => <View key={tab} style={styles.row}>
        <Ionicons accessible={false} name={record.observedTabs.includes(tab) ? 'checkmark-circle' : 'ellipse-outline'} color={record.observedTabs.includes(tab) ? c.accent : c.muted} size={17} />
        <Text style={[styles.copy, styles.flex, { color: c.text }]}>{pipelineStages[index]}</Text>
        <Text style={[styles.caption, { color: c.muted }]}>{record.observedTabs.includes(tab) ? 'Recorded' : 'Not recorded'}</Text>
      </View>)}
      {record.issues.map(issue => <Text key={issue} style={[styles.copy, { color: c.red }]}>{issue}</Text>)}
    </View>}
  </View>
}
function Workload({ c, records, onStage }: { c: Colors; records: PipelineRecord[]; onStage: (stage: PipelineTabName) => void }) {
  const a = analyzePipeline(records)
  return <Panel c={c}>
    <Heading c={c}>Production pipeline</Heading>
    <Copy c={c} muted>{a.unpublished} unpublished videos · latest recorded stage</Copy>
    {a.stages.map(stage => <Pressable key={stage.tab} accessibilityRole="button" accessibilityLabel={stage.stage + ', ' + stage.total + ' unpublished videos. View videos'} onPress={() => onStage(stage.tab)}
      style={({ pressed }) => [styles.stageRow, { opacity: pressed ? 0.65 : 1 }]}>
      <Text style={[styles.stageName, { color: c.text }]}>{stage.stage}</Text>
      <View style={styles.flex}>
        <View style={[styles.track, styles.stacked, { backgroundColor: c.track }]}>
          {([['active', c.blue], ['waiting', c.amber], ['completed', c.accent], ['review', c.red]] as const).map(([state, color]) =>
            <View key={state} style={{ backgroundColor: color, width: `${a.unpublished ? stage[state] / a.unpublished * 100 : 0}%` }} />)}
        </View>
      </View>
      <Text style={[styles.count, { color: c.text }]}>{stage.total}</Text>
      <Ionicons accessible={false} name="chevron-forward" size={13} color={c.muted} />
    </Pressable>)}
    <View style={styles.wrap}>
      {([['Active', c.blue], ['Waiting', c.amber], ['Completed', c.accent], ['Review', c.red]] as const).map(([label, color]) => <View key={label} style={styles.legend}><View style={[styles.dot, { backgroundColor: color }]} /><Text style={[styles.caption, { color: c.muted }]}>{label}</Text></View>)}
    </View>
    <Copy c={c} muted>{a.highestStages.length ? 'Largest workload: ' + a.highestStages.join(', ') : 'No unpublished workload.'} Counts are not measured processing times.</Copy>
  </Panel>
}
function AgentCard({ c, agent, group, preview, open }: { c: Colors; agent: AgentRecord; group: AgentGroup; preview: boolean; open: (url: string) => void }) {
  const [expanded, setExpanded] = useState(false)
  const status = agent.lastRun?.status ?? (group.runsAvailable ? 'No recent run' : 'Run data unavailable')
  const tone = agent.notUsed ? { fg: c.amber, bg: c.amberBg } : status === 'Failed' ? { fg: c.red, bg: c.redBg } :
    status === 'Success' ? { fg: c.accent, bg: c.accentBg } : { fg: c.muted, bg: c.inset }
  return <View style={[styles.video, { backgroundColor: c.panel, borderColor: c.border }]}>
    <Pressable accessibilityRole="button" accessibilityState={{ expanded }} onPress={() => setExpanded(value => !value)} style={styles.videoButton}>
      <View style={styles.rowWrap}>
        <Text style={[styles.format, { color: c.accent, backgroundColor: c.accentBg }]}>{group.format}</Text>
        <Text style={[styles.videoTitle, styles.flex, { color: c.text }]}>{agent.name}</Text>
        <Ionicons accessible={false} name={expanded ? 'chevron-up' : 'chevron-down'} size={18} color={c.muted} />
      </View>
      <View style={styles.rowWrap}>
        <View style={[styles.pill, { backgroundColor: tone.bg }]}><Text style={[styles.pillText, { color: tone.fg }]}>{agent.notUsed ? 'Not used' : status}</Text></View>
        {agent.notUsed && <Copy c={c} muted>{status}</Copy>}
        {agent.lastRun && !preview && <Copy c={c} muted>{new Date(agent.lastRun.createdAt).toLocaleString()}</Copy>}
      </View>
    </Pressable>
    {expanded && <View style={[styles.detail, { borderColor: c.border }]}>
      <Copy c={c} muted>Language: {agent.language || 'Unavailable'}</Copy>
      <Copy c={c} muted>Latest observed run: {status}</Copy>
      {!preview && agentScriptUrl(agent.path) && <LinkButton c={c} title="Inspect in Windmill" onPress={() => { const url = agentScriptUrl(agent.path); if (url) open(url) }} />}
      {preview && <Copy c={c} muted>Illustrative agent · no production access</Copy>}
    </View>}
  </View>
}
function Agents({ c, format }: { c: Colors; format: PipelineFormat | 'all' }) {
  const live = useAgentDashboard()
  const [query, setQuery] = useState('')
  const [linkError, setLinkError] = useState(false)
  const [onlyFailed, setOnlyFailed] = useState(false)
  function open(url: string) {
    if (live.preview) return
    setLinkError(false)
    void Linking.openURL(url).catch(() => setLinkError(true))
  }
  const groups = live.snapshot?.formats.filter(group => format === 'all' || group.format === format) ?? []
  return <>
    <Panel c={c}>
      <Heading c={c}>Production agents</Heading>
      <Copy c={c} muted>{live.preview ? 'Sample agents · Offline preview' : live.loading ? 'Reading Windmill…' : live.snapshot ? 'Read-only · ' + new Date(live.snapshot.syncedAt).toLocaleString() : 'No verified agent snapshot'}</Copy>
      {!live.preview && <LinkButton c={c} title="Open operator dashboard" onPress={() => open(operatorDashboardUrl)} />}
      {!live.preview && live.connected && !live.loading && <LinkButton c={c} title="Refresh agents" onPress={live.refresh} />}
      {!live.preview && !live.connected && <Copy c={c} muted>Uses the existing saved iPhone connection.</Copy>}
      {!!live.error && <Text style={[styles.copy, { color: c.red }]}>{live.error}</Text>}
      {linkError && <Copy c={c} muted>Could not open Windmill.</Copy>}
      {live.snapshot && <>
        <TextInput accessibilityLabel="Search agents" value={query} onChangeText={setQuery} placeholder="Find agent" placeholderTextColor={c.muted} autoCorrect={false} autoCapitalize="none" style={[styles.input, { backgroundColor: c.inset, color: c.text, borderColor: c.border }]} />
        <Segment c={c} label="Agent run filter" items={['All', 'Failed'] as const} value={onlyFailed ? 'Failed' : 'All'} onChange={value => setOnlyFailed(value === 'Failed')} />
      </>}
      <Copy c={c} muted>Recent observed runs only. No run, edit or deploy action is performed here.</Copy>
    </Panel>
    {groups.map(group => {
      const visible = filterAgents(group.agents ?? [], query).filter(agent => !onlyFailed || agent.lastRun?.status === 'Failed')
      return <View key={group.format} style={{ gap: 8 }}>
        <Heading c={c}>{group.format === 'SF' ? 'Short-form' : 'Long-form'} · {group.agents === null ? 'Unavailable' : group.agents.length + (group.inventoryLimited ? '+' : '')}</Heading>
        {group.agents === null && <Copy c={c} muted>Inventory unavailable.</Copy>}
        {group.inventoryLimited && <Copy c={c} muted>Inventory limited to first 100 records.</Copy>}
        {!group.runsAvailable && <Copy c={c} muted>Recent run access unavailable; failed-run count is unknown.</Copy>}
        {group.agents !== null && !visible.length && <Copy c={c} muted>{onlyFailed && !group.runsAvailable ? 'Cannot verify failed runs.' : 'No matching agents in returned records.'}</Copy>}
        {visible.map(agent => <AgentCard key={agent.path} c={c} agent={agent} group={group} preview={live.preview} open={open} />)}
      </View>
    })}
  </>
}
export function AmpCoreXScreen() {
  const { isDark } = useStudioTheme()
  const { width, fontScale } = useWindowDimensions()
  const c = isDark ? palette.dark : palette.light
  const [planner, setPlanner] = useState(false)
  const [section, setSection] = useState<Section>('Overview')
  const [format, setFormat] = useState<FormatChoice>('All')
  const [filter, setFilter] = useState<FilterChoice>('All')
  const [stage, setStage] = useState<StageChoice>('all')
  const [unpublished, setUnpublished] = useState(false)
  const [query, setQuery] = useState('')
  const live = usePipelineDashboard(!planner)
  const result = useMemo(() => live.snapshot ? consolidatePipelines(live.snapshot.tabs) : null, [live.snapshot])
  const records = result?.records ?? []
  const formatRecords = filterPipeline(records, formatMap[format], 'all', '')
  const summary = summarizePipeline(formatRecords)
  const visible = filterPipeline(records, formatMap[format], filterMap[filter], query, stage, unpublished)
  function browse(nextFilter: FilterChoice = 'All', nextStage: StageChoice = 'all', onlyUnpublished = false) {
    setFilter(nextFilter); setStage(nextStage); setUnpublished(onlyUnpublished); setQuery(''); setSection('Videos')
  }
  if (planner) return <LocalPlanner onBack={() => setPlanner(false)} />
  const status = !live.available ? 'Private iPhone only' : live.connectionStatus === 'loading' ? 'Restoring connection' :
    !live.connected ? 'Saved connection unavailable' : live.refreshing ? 'Synchronizing' :
    live.error ? (live.snapshot ? 'Refresh failed · cached data' : 'Connection failed') :
    live.stale ? 'Cached data · stale' : live.snapshot ? 'Connected' : 'Awaiting synchronization'
  const metrics: { title: string; count: number; filter: FilterChoice; color: string }[] = [
    { title: 'In production', count: summary.inProduction, filter: 'Active', color: c.blue },
    { title: 'Waiting', count: summary.waiting, filter: 'Waiting', color: c.amber },
    { title: 'Completed', count: summary.readyForReview - summary.needsReview, filter: 'Completed', color: c.accent },
    { title: 'Published', count: summary.published, filter: 'Published', color: c.accent },
    { title: 'Needs review', count: summary.needsReview, filter: 'Needs review', color: c.red },
  ]
  return <ScrollView style={{ backgroundColor: c.bg }} contentContainerStyle={styles.screen} contentInsetAdjustmentBehavior="automatic"
    refreshControl={<RefreshControl refreshing={live.refreshing} onRefresh={live.refresh} tintColor={c.accent} />}>
    <View style={styles.hero}>
      <View style={styles.row}>
        <View style={styles.flex}>
          <Text style={styles.eyebrow}>AMPCOREX / STUDIO</Text>
          <Text accessibilityRole="header" style={styles.heroTitle}>Control Center</Text>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Refresh production" accessibilityState={{ disabled: !live.connected || live.refreshing }}
          disabled={!live.connected || live.refreshing} onPress={live.refresh}
          style={({ pressed }) => [styles.refresh, { opacity: !live.connected || live.refreshing ? 0.45 : pressed ? 0.7 : 1 }]}>
          <Ionicons accessible={false} name="refresh" size={21} color={brand.teal} />
        </Pressable>
      </View>
      <View style={styles.rowWrap}><View style={[styles.dot, { backgroundColor: live.snapshot && !live.stale && !live.error ? brand.teal : brand.orange }]} /><Text style={styles.heroStatus}>{status}</Text></View>
      <Text style={styles.heroStatus}>Last successful sync: {live.snapshot ? new Date(live.snapshot.syncedAt).toLocaleString() : 'Not synchronized'}</Text>
    </View>
    {!!live.error && <Text style={[styles.copy, { color: c.red }]}>{live.error}</Text>}
    {!live.connected && live.available && <Copy c={c} muted>Check the saved connection in Settings.</Copy>}
    {live.stale && <Text style={[styles.copy, { color: c.amber }]}>Showing the last successful snapshot, not current production status.</Text>}
    <View style={[styles.nav, { borderColor: c.border }]}>
      {sections.map(item => <Pressable key={item} accessibilityRole="tab" accessibilityState={{ selected: section === item }} onPress={() => setSection(item)}
        style={[styles.navTab, { borderBottomColor: section === item ? c.accent : 'transparent', backgroundColor: section === item ? c.accentBg : c.panel }]}>
        <Text style={[styles.navText, { color: section === item ? c.accent : c.muted }]}>{item}</Text>
      </Pressable>)}
    </View>
    <Segment c={c} label="Production format" items={formats} value={format} onChange={setFormat} />
    {section !== 'Agents' && !result && <Panel c={c}><Heading c={c}>Awaiting production data</Heading><Copy c={c} muted>No verified production snapshot is available yet.</Copy></Panel>}
    {section === 'Overview' && <>
      <View style={styles.metrics}>
        {metrics.map(metric => <Pressable key={metric.title} accessibilityRole="button" accessibilityLabel={metric.title + ': ' + (result ? metric.count : 'Unavailable')} onPress={() => browse(metric.filter)}
          style={({ pressed }) => [styles.metric, { flexBasis: width / fontScale < 330 ? '100%' : '45%', backgroundColor: c.panel, borderColor: c.border, opacity: pressed ? 0.75 : 1 }]}>
          <View style={[styles.metricMark, { backgroundColor: metric.color }]} />
          <Text style={[styles.metricValue, { color: c.text }]}>{result ? metric.count : '—'}</Text>
          <Text style={[styles.caption, { color: c.muted }]}>{metric.title}</Text>
        </Pressable>)}
      </View>
      {result && <>
        <Workload c={c} records={formatRecords} onStage={tab => browse('All', tab, true)} />
        <Panel c={c}>
          <Heading c={c}>Agents</Heading>
          <Copy c={c} muted>Inspect production scripts and recent observed runs.</Copy>
          <LinkButton c={c} title="View agents" onPress={() => setSection('Agents')} />
        </Panel>
        <View style={styles.rowWrap}><View style={styles.flex}><Heading c={c}>Production videos</Heading><Copy c={c} muted>{formatRecords.length} videos · priority order</Copy></View><LinkButton c={c} title="View all" onPress={() => browse()} /></View>
        {formatRecords.slice(0, 4).map(record => <VideoCard key={record.key} c={c} record={record} />)}
        {!formatRecords.length && <Copy c={c} muted>No videos in this format.</Copy>}
      </>}
    </>}
    {section === 'Videos' && <>
      <Panel c={c}>
        <Heading c={c}>Production videos</Heading>
        <TextInput accessibilityLabel="Search video ID, title or topic" value={query} onChangeText={setQuery} placeholder="Search video ID or title" placeholderTextColor={c.muted} autoCorrect={false} autoCapitalize="none" style={[styles.input, { backgroundColor: c.inset, color: c.text, borderColor: c.border }]} />
        <Segment c={c} label="Production status" items={filters} value={filter} onChange={next => { setFilter(next); setUnpublished(false) }} />
        {stage !== 'all' && <LinkButton c={c} title={'Clear stage: ' + pipelineStages[pipelineTabs.indexOf(stage)]} onPress={() => { setStage('all'); setUnpublished(false) }} />}
        {unpublished && <Copy c={c} muted>Unpublished videos only</Copy>}
        <Copy c={c} muted>{result ? visible.length + ' of ' + formatRecords.length + ' videos' : 'Unavailable'}</Copy>
      </Panel>
      {visible.map(record => <VideoCard key={record.key} c={c} record={record} />)}
      {result && !visible.length && <Copy c={c} muted>No matching production videos.</Copy>}
    </>}
    {section === 'Agents' && <Agents c={c} format={formatMap[format]} />}
    {section !== 'Agents' && !!result?.warnings.length && <Panel c={c}><Heading c={c}>Source warnings</Heading>{result.warnings.map((warning, index) => <Text key={index} style={[styles.caption, { color: c.red }]}>{warning}</Text>)}</Panel>}
    <LinkButton c={c} title="Open local planning records" onPress={() => setPlanner(true)} />
  </ScrollView>
}
const styles = StyleSheet.create({
  screen: { paddingHorizontal: 14, paddingTop: 12, paddingBottom: 32, gap: 12, width: '100%', maxWidth: 760, alignSelf: 'center' },
  hero: { backgroundColor: brand.navy, padding: 16, borderRadius: 12, gap: 8 },
  eyebrow: { color: brand.teal, fontSize: 11, fontWeight: '700', letterSpacing: 1.2 },
  heroTitle: { color: brand.white, fontSize: 26, fontWeight: '700', marginTop: 3 },
  heroStatus: { color: '#B5C6DA', fontSize: 12, flexShrink: 1 },
  refresh: { minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#34526E', borderRadius: 9, backgroundColor: '#142440' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  rowWrap: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  flex: { flex: 1, minWidth: 0 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  panel: { padding: 14, gap: 10, borderWidth: 1, borderRadius: 10 },
  heading: { fontSize: 17, fontWeight: '700' },
  copy: { fontSize: 14, lineHeight: 20 },
  caption: { fontSize: 12, lineHeight: 17, flexShrink: 1 },
  bold: { fontWeight: '700' },
  nav: { flexDirection: 'row', borderBottomWidth: 1, gap: 4 },
  navTab: { flex: 1, minHeight: 44, justifyContent: 'center', alignItems: 'center', paddingVertical: 8, paddingHorizontal: 3, borderBottomWidth: 2, borderTopLeftRadius: 7, borderTopRightRadius: 7 },
  navText: { fontSize: 14, fontWeight: '700', textAlign: 'center' },
  chip: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 10, paddingVertical: 7, borderRadius: 7, borderWidth: 1 },
  chipText: { fontSize: 13, fontWeight: '600' },
  metrics: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  metric: { flexGrow: 1, minHeight: 76, padding: 10, gap: 4, borderWidth: 1, borderRadius: 9 },
  metricMark: { width: 22, height: 3, borderRadius: 2 },
  metricValue: { fontSize: 25, fontWeight: '700', fontVariant: ['tabular-nums'] },
  stageRow: { flexDirection: 'row', alignItems: 'center', gap: 7, minHeight: 44 },
  stageName: { fontSize: 12, flexBasis: '30%', flexShrink: 1 },
  count: { minWidth: 20, textAlign: 'right', fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'] },
  track: { height: 8, borderRadius: 5, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 5 },
  stacked: { flexDirection: 'row' },
  legend: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  costTotal: { fontSize: 25, fontWeight: '700', fontVariant: ['tabular-nums'] },
  chartItem: { gap: 5, paddingVertical: 3 },
  video: { borderWidth: 1, borderRadius: 10, overflow: 'hidden' },
  videoButton: { padding: 12, gap: 7 },
  videoTitle: { fontSize: 16, fontWeight: '700', lineHeight: 22 },
  format: { fontSize: 11, fontWeight: '700', paddingVertical: 3, paddingHorizontal: 6, borderRadius: 4 },
  pill: { paddingHorizontal: 6, paddingVertical: 3, borderRadius: 4, flexShrink: 1 },
  pillText: { fontSize: 11, fontWeight: '700' },
  progress: { flexDirection: 'row', gap: 3 },
  progressSegment: { flex: 1, height: 5, borderRadius: 3 },
  detail: { borderTopWidth: 1, padding: 10, gap: 8 },
  link: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 4 },
  linkText: { fontSize: 14, fontWeight: '700', flexShrink: 1 },
  input: { minHeight: 44, borderWidth: 1, borderRadius: 7, paddingHorizontal: 10, paddingVertical: 8, fontSize: 15 },
})
