import type { Notes } from '../../workspace/api'

export const meetingLimitMs = 120 * 60_000
export const segmentLimitMs = 15 * 60_000
const segmentPrefix = 'omar-studio-segment-v1:'

export type RecordingSegment = { id: string; durationMs: number; transcript?: string }
export type MeetingIdentity = { id: string; title: string; startedAt: number }
export type MeetingDeletion = { id: string; audioIds: string[] }

export type Meeting = {
  id: string
  title: string
  startedAt: number
  durationMs: number
  status: 'pending' | 'processed'
  audioUri?: string
  segments?: RecordingSegment[]
  transcript?: string
  notes?: Notes
}

export function recordingSegments(meeting: Meeting): RecordingSegment[] {
  return meeting.segments ?? (meeting.audioUri ? [{ id: meeting.id, durationMs: meeting.durationMs }] : [])
}

export function planMeetingDeletion(history: Meeting[], ids: string[]): MeetingDeletion[] {
  const selected = new Set(ids)
  return history.filter(meeting => selected.has(meeting.id))
    .map(meeting => ({ id: meeting.id, audioIds: recordingSegments(meeting).map(part => part.id) }))
}

export function segmentTitle(meeting: MeetingIdentity) {
  return segmentPrefix + JSON.stringify([meeting.id, meeting.startedAt, meeting.title])
}

function segmentMeeting(title: string): MeetingIdentity | null {
  if (!title.startsWith(segmentPrefix)) return null
  try {
    const [id, startedAt, name] = JSON.parse(title.slice(segmentPrefix.length))
    if (typeof id === 'string' && /^[a-z0-9]+-[a-z0-9]+$/.test(id) && Number.isFinite(startedAt) && typeof name === 'string') {
      return { id, startedAt, title: name }
    }
  } catch { /* An older meeting may have an ordinary title beginning with this prefix. */ }
  return null
}

export function recoverSegments(saved: Meeting[], recovered: Meeting[], excluded = new Set<string>()) {
  const meetings = new Map(saved.map(meeting => [meeting.id, meeting]))
  for (const clip of [...recovered].sort((a, b) => a.startedAt - b.startedAt)) {
    const group = segmentMeeting(clip.title)
    if (excluded.has(clip.id) || (group && excluded.has(group.id))) continue
    if (!group) {
      if (!meetings.has(clip.id)) meetings.set(clip.id, clip)
      continue
    }
    const meeting = meetings.get(group.id) ?? { ...group, durationMs: 0, status: 'pending' as const }
    const segments = recordingSegments(meeting)
    if (!clip.audioUri || segments.some(part => part.id === clip.id)) continue
    meetings.set(group.id, {
      ...meeting, segments: [...segments, { id: clip.id, durationMs: clip.durationMs }],
      durationMs: meeting.durationMs + clip.durationMs,
    })
  }
  return [...meetings.values()].sort((a, b) => b.startedAt - a.startedAt)
}

export function recordingBoundary(completedMs: number, segmentMs: number) {
  if (completedMs + segmentMs >= meetingLimitMs) return 'finish'
  if (segmentMs >= segmentLimitMs) return 'rotate'
  return 'continue'
}

export type MeetingState = { startedAt: number | null; history: Meeting[] }
export type MeetingAction = { type: 'start'; at: number } | { type: 'stop'; at: number; id: string }

export const initialMeetingState: MeetingState = { startedAt: null, history: [] }

export function meetingReducer(state: MeetingState, action: MeetingAction): MeetingState {
  if (action.type === 'start') {
    return state.startedAt === null ? { ...state, startedAt: action.at } : state
  }
  if (state.startedAt === null) return state

  const meeting: Meeting = {
    id: action.id,
    title: `Meeting ${state.history.length + 1}`,
    startedAt: state.startedAt,
    durationMs: Math.max(0, action.at - state.startedAt),
    status: 'pending',
  }

  return { startedAt: null, history: [meeting, ...state.history] }
}

export function formatDuration(ms: number): string {
  const seconds = Math.floor(Math.max(0, ms) / 1000)
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map(unit => String(unit).padStart(2, '0'))
    .join(':')
}

export const meetingStatus: Record<Meeting['status'], string> = {
  pending: 'Awaiting processing',
  processed: 'Processed',
}

export function formatMeetingDate(timestamp: number): string {
  return new Date(timestamp).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}


export function mergeRecordings(saved: Meeting[], recovered: Meeting[]) {
  const byId = new Map(recovered.map(meeting => [meeting.id, meeting]))
  for (const meeting of saved) byId.set(meeting.id, meeting)
  return [...byId.values()].sort((a, b) => b.startedAt - a.startedAt)
}

export function searchMeetings(meetings: Meeting[], query: string) {
  const terms = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean)
  return meetings.filter(meeting => {
    const text = [meeting.title, meeting.transcript, meeting.notes?.summary].join(' ').toLocaleLowerCase()
    return terms.every(term => text.includes(term))
  })
}

export function formatNotes(notes: Notes) {
  return [notes.summary, 'Decisions', ...notes.decisions.map(item => '• ' + item),
    'Action items', ...notes.actions.map(item => '• ' + item)].join('\n')
}

export function transcriptSections(text: string) {
  const sections: string[] = []
  const maxLength = 45_000
  let remaining = text.trim()
  while (remaining.length > maxLength) {
    const space = remaining.lastIndexOf(' ', maxLength)
    const end = space > maxLength / 2 ? space : maxLength
    sections.push(remaining.slice(0, end))
    remaining = remaining.slice(end).trimStart()
  }
  if (remaining) sections.push(remaining)
  return sections
}
