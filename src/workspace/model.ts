import type { Notes } from './api'

export type Task = { id: string; title: string; due: string; source: string; done: boolean; reminderAt?: number }
export type CaptureKind = 'meeting' | 'padel' | 'ampcorex' | 'task' | 'general'
export type Attachment = { id: string; name: string; type: string }
export type Capture = { id: string; text: string; kind: CaptureKind; at: number; attachment?: Attachment; notes?: Notes }
export type Match = { id: string; partner: string; opponents: string; side: 'left' | 'right'; us: number; them: number; at: number }
export type ProductionStage = 'Idea' | 'Scored' | 'Scripted' | 'Recorded' | 'Visualized' | 'Ready' | 'Published' | 'Blocked'
export const stages: ProductionStage[] = ['Idea', 'Scored', 'Scripted', 'Recorded', 'Visualized', 'Ready', 'Published', 'Blocked']
export type ProductionItem = { id: string; title: string; format: 'LF' | 'SF'; stage: ProductionStage; next: string }
export type WorkspaceData = { tasks: Task[]; captures: Capture[]; matches: Match[]; production: ProductionItem[] }
export const emptyWorkspace: WorkspaceData = { tasks: [], captures: [], matches: [], production: [] }
export const makeId = () => Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10)
export function classify(text: string): CaptureKind {
  if (/\b(padel|padelboard|matchi|partner|opponents)\b/i.test(text)) return 'padel'
  if (/\b(ampcorex|youtube|ax-lf|ax-sf|video pipeline)\b/i.test(text)) return 'ampcorex'
  if (/\b(meeting|minutes|transcript|agenda)\b/i.test(text)) return 'meeting'
  if (/\b(deadline|due|remind|appointment|invoice|follow up|todo|to-do)\b/i.test(text)) return 'task'
  return 'general'
}
export function matchStats(matches: Match[]) {
  const wins = matches.filter(m => m.us > m.them).length
  const losses = matches.filter(m => m.us < m.them).length
  const draws = matches.length - wins - losses
  return { wins, losses, draws, total: matches.length, points: wins * 25 - losses * 15 + draws * 5, winRate: matches.length ? Math.round(wins / matches.length * 100) : null }
}
export function partnerStats(matches: Match[]) {
  const groups = new Map<string, Match[]>()
  for (const m of matches) {
    const key = m.partner.trim().toLocaleLowerCase()
    groups.set(key, [...(groups.get(key) ?? []), m])
  }
  return [...groups.values()].map(group => ({ partner: group[0].partner, ...matchStats(group), left: matchStats(group.filter(m => m.side === 'left')), right: matchStats(group.filter(m => m.side === 'right')) })).sort((a,b) => b.total - a.total)
}
export function validScore(value: string) {
  return /^\d{1,3}$/.test(value.trim())
}
export function isDueDate(value: string) {
  if (!value) return true
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const d = new Date(value + 'T00:00:00Z')
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0,10) === value
}
export function parseWorkspace(raw: string): WorkspaceData {
  if (!raw) return emptyWorkspace
  const parsed: unknown = JSON.parse(raw)
  if (!parsed || typeof parsed !== 'object') throw new Error('Invalid workspace')
  const candidate = parsed as Partial<WorkspaceData>
  if (Object.keys(emptyWorkspace).some(key => !Array.isArray(candidate[key as keyof WorkspaceData]))) {
    throw new Error('Invalid workspace')
  }
  if (Object.values(candidate).some(entries => Array.isArray(entries) && entries.some(entry =>
    !entry || typeof entry !== 'object' || typeof entry.id !== 'string'
  ))) throw new Error('Invalid workspace entry')
  return { ...emptyWorkspace, ...candidate }
}

export function addFollowUps(data: WorkspaceData, source: string, titles: string[]): WorkspaceData {
  const existing = new Set(data.tasks.filter(task => task.source === source).map(task => task.title))
  const tasks: Task[] = []
  for (const title of titles) {
    const clean = title.trim()
    if (!clean || existing.has(clean)) continue
    existing.add(clean)
    tasks.push({ id: makeId(), title: clean, source, due: '', done: false })
  }
  return tasks.length ? { ...data, tasks: [...tasks, ...data.tasks] } : data
}

export function reminderTime(due: string, now = Date.now()) {
  if (!due || !isDueDate(due)) return null
  const [year, month, day] = due.split('-').map(Number)
  const time = new Date(year, month - 1, day, 9).getTime()
  return time > now ? time : null
}


function containsTerms(text: string, query: string) {
  const normalized = text.toLocaleLowerCase()
  return query.trim().toLocaleLowerCase().split(/\s+/).every(term => normalized.includes(term))
}

export function filterCaptures(captures: Capture[], kind: 'all' | CaptureKind, query: string) {
  return captures.filter(item => (kind === 'all' || item.kind === kind) &&
    containsTerms([item.text, item.attachment?.name, item.notes?.summary].join(' '), query))
}

export function filterMatches(matches: Match[], side: 'all' | Match['side'], query: string) {
  return matches.filter(match => (side === 'all' || match.side === side) &&
    containsTerms(match.partner + ' ' + match.opponents, query))
}

export function filterProduction(items: ProductionItem[], format: 'all' | ProductionItem['format'], query: string) {
  return items.filter(item => (format === 'all' || item.format === format) &&
    containsTerms([item.title, item.stage, item.next].join(' '), query))
}
