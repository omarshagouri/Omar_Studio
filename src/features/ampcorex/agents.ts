import type { PipelineFormat } from './pipeline'
export type RunStatus = 'Success' | 'Failed' | 'Running' | 'Canceled'
export type AgentRecord = { path: string; name: string; language: string; notUsed: boolean; lastRun: { status: RunStatus; createdAt: string } | null }
export type AgentGroup = { format: PipelineFormat; agents: AgentRecord[] | null; inventoryLimited: boolean; runsAvailable: boolean }
export type AgentSnapshot = { syncedAt: string; formats: AgentGroup[] }
export const operatorDashboardUrl = 'https://studio.ampcorex.com/apps_raw/edit/f/ampcorex/operator_dashboard?view=preview&nomenubar=true&workspace=ampcorex'
const prefixes = { SF: 'f/ampcorex/Short_Form/', LF: 'f/ampcorex/Long_form/' }
const runStatuses = ['Success', 'Failed', 'Running', 'Canceled']
function validDate(value: unknown): value is string { return typeof value === 'string' && Number.isFinite(Date.parse(value)) }
export function decodeAgentSnapshot(value: unknown): AgentSnapshot {
  if (!value || typeof value !== 'object') throw Error('Invalid agent response.')
  const source = value as Partial<AgentSnapshot>
  if (!validDate(source.syncedAt) || !Array.isArray(source.formats) || source.formats.length !== 2) throw Error('Incomplete agent response.')
  const seen = new Set<string>()
  const formats = source.formats.map(group => {
    if (!group || (group.format !== 'SF' && group.format !== 'LF') || seen.has(group.format) ||
      typeof group.inventoryLimited !== 'boolean' || typeof group.runsAvailable !== 'boolean' ||
      (group.agents !== null && (!Array.isArray(group.agents) || group.agents.length > 100))) throw Error('Invalid agent group.')
    seen.add(group.format)
    const paths = new Set<string>()
    const agents = group.agents?.map(agent => {
      if (!agent || typeof agent.path !== 'string' || !agent.path.startsWith(prefixes[group.format]) || !/^f\/ampcorex\/(Short_Form|Long_form)\/[A-Za-z0-9_/-]+$/.test(agent.path) || agent.path.length > 200 ||
        paths.has(agent.path) || typeof agent.name !== 'string' || !agent.name || agent.name.length > 160 ||
        typeof agent.language !== 'string' || agent.language.length > 32 || typeof agent.notUsed !== 'boolean' ||
        (agent.lastRun !== null && (!agent.lastRun || !group.runsAvailable || !runStatuses.includes(agent.lastRun.status) || !validDate(agent.lastRun.createdAt)))) throw Error('Invalid agent record.')
      paths.add(agent.path)
      return { path: agent.path, name: agent.name, language: agent.language, notUsed: agent.notUsed,
        lastRun: agent.lastRun ? { status: agent.lastRun.status, createdAt: agent.lastRun.createdAt } : null }
    }) ?? null
    return { format: group.format, agents, inventoryLimited: group.inventoryLimited, runsAvailable: group.runsAvailable }
  })
  return { syncedAt: source.syncedAt, formats }
}
export function agentScriptUrl(path: string) {
  if (!/^f\/ampcorex\/(Short_Form|Long_form)\/[A-Za-z0-9_/-]+$/.test(path) || path.length > 200) return null
  return 'https://studio.ampcorex.com/scripts/get/' + path + '?workspace=ampcorex'
}
export function filterAgents(records: AgentRecord[], query: string) {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  return records.filter(record => words.every(word => (record.name + ' ' + record.path).toLowerCase().includes(word)))
}
