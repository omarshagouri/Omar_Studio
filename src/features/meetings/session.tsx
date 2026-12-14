import AsyncStorage from '@react-native-async-storage/async-storage'
import { createContext, useCallback, useContext, useEffect, useRef, useState, type PropsWithChildren } from 'react'
import { AppState } from 'react-native'
import { defaultBackend, normalizeBackendUrl, type Connection } from '../../workspace/api'
import { device } from '../../workspace/native'
import { makeId } from '../../workspace/model'
import { deleteRecording } from './audio'
import { mergeRecordings, planMeetingDeletion, recordingSegments, recoverSegments, type Meeting, type MeetingDeletion } from './model'
import { useMeetingRecorder } from './recording'

const historyKey = 'omar-studio.meeting-history.v1'
const deletionKey = 'omar-studio.meeting-deletions.v1'
const emptyConnection = { url: defaultBackend, token: '' }
type ConnectionStatus = 'loading' | 'saved' | 'missing' | 'unavailable'
type Session = ReturnType<typeof useMeetingRecorder> & {
  history: Meeting[]; ready: boolean; error: string; historyNotice: string; deletionPending: boolean
  connection: Connection; connectionStatus: ConnectionStatus
  connect: (connection: Connection | null) => Promise<void>
  retryConnection: () => void
  createNotes: (title: string) => Promise<string>
  patch: (id: string, values: Partial<Meeting>) => Promise<void>
  claimMeeting: (id: string) => boolean
  releaseMeeting: (id: string) => void
  deleteMeetings: (ids: string[]) => Promise<void>
  retryDeletions: () => Promise<void>
}
const Context = createContext<Session | null>(null)

export function MeetingProvider({ children }: PropsWithChildren) {
  const historyRef = useRef<Meeting[]>([])
  const writes = useRef(Promise.resolve())
  const inUse = useRef(new Set<string>())
  const deletions = useRef<MeetingDeletion[]>([])
  const [history, setHistory] = useState<Meeting[]>([])
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const [historyNotice, setHistoryNotice] = useState('')
  const [deletionPending, setDeletionPending] = useState(false)
  const [connection, setConnection] = useState<Connection>(emptyConnection)
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('loading')
  const [connectionRetry, setConnectionRetry] = useState(0)
  const connectionRevision = useRef(0)
  const connectionSaved = connectionStatus === 'saved'

  const writeHistory = useCallback(async (next: Meeting[]) => {
    await AsyncStorage.setItem(historyKey, JSON.stringify(next))
    historyRef.current = next
    setHistory(next)
  }, [])

  const enqueue = useCallback((operation: () => Promise<void>) => {
    const write = writes.current.then(operation)
    writes.current = write.catch(() => {})
    return write
  }, [])

  const cleanDeletions = useCallback(async () => {
    if (!deletions.current.length) return
    const ids = new Set(deletions.current.map(entry => entry.id))
    const audioIds = [...new Set(deletions.current.flatMap(entry => entry.audioIds))]
    await writeHistory(historyRef.current.filter(meeting => !ids.has(meeting.id)))
    for (const id of audioIds) deleteRecording(id)
    await device?.acknowledgeRecordings(audioIds)
    await AsyncStorage.removeItem(deletionKey)
    deletions.current = []
    setDeletionPending(false)
  }, [writeHistory])

  const saveClip = useCallback((clip: Meeting) => enqueue(async () => {
    const pending = await device?.recoverRecordings().catch(() => []) ?? []
    const excluded = new Set(deletions.current.flatMap(entry => [entry.id, ...entry.audioIds]))
    const merged = recoverSegments(historyRef.current, [...pending, clip], excluded)
    await writeHistory(merged)
    const committed = new Set(merged.flatMap(meeting => recordingSegments(meeting).map(part => part.id)))
    await device?.acknowledgeRecordings([...new Set([...pending, clip].filter(part => committed.has(part.id)).map(part => part.id))]).catch(() => {})
  }), [enqueue, writeHistory])

  const recorder = useMeetingRecorder(ready, saveClip)

  useEffect(() => {
    let mounted = true
    async function restore() {
      try {
        const [stored, pending] = await Promise.all([AsyncStorage.getItem(historyKey), AsyncStorage.getItem(deletionKey)])
        const saved: Meeting[] = stored ? JSON.parse(stored) : []
        if (!Array.isArray(saved)) throw new Error('Invalid meeting history.')
        const queue: MeetingDeletion[] = pending ? JSON.parse(pending) : []
        if (!Array.isArray(queue)) throw new Error('Invalid deletion history.')
        const excluded = new Set(queue.flatMap(entry => [entry.id, ...entry.audioIds]))
        const recovered = await device?.recoverRecordings() ?? []
        if (!mounted) return
        deletions.current = queue
        setDeletionPending(queue.length > 0)
        const merged = recoverSegments(saved.filter(meeting => !excluded.has(meeting.id)), recovered, excluded)
        historyRef.current = merged
        setHistory(merged)
        if (recovered.length) {
          await writeHistory(merged)
          const committedIds = new Set(merged.flatMap(meeting => recordingSegments(meeting).map(part => part.id)))
          await device?.acknowledgeRecordings(recovered.filter(clip => committedIds.has(clip.id)).map(clip => clip.id)).catch(() => {})
          if (recovered.some(clip => committedIds.has(clip.id))) setHistoryNotice('Audio from an earlier recording was recovered in Meeting history.')
        }
        if (queue.length) await cleanDeletions().catch(() => {})
        setReady(true)
      } catch {
        if (mounted) setError('Could not load or save local history. Existing recordings are still on this device.')
      }
    }
    void restore()
    return () => { mounted = false }
  }, [cleanDeletions, writeHistory])

  useEffect(() => {
    if (connectionSaved) return
    let mounted = true
    let reading = false

    async function restoreConnection() {
      if (reading) return
      reading = true
      const revision = connectionRevision.current
      const isCurrent = () => mounted && revision === connectionRevision.current
      try {
        if (!device) throw new Error('Keychain is unavailable.')
        const stored = await device.readConnection()
        if (!isCurrent()) return
        if (stored == null) {
          setConnectionStatus('missing')
          return
        }
        const value = JSON.parse(stored) as Partial<Connection> | null
        const url = typeof value?.url === 'string' && normalizeBackendUrl(value.url)
        if (!url || typeof value?.token !== 'string' || !/^[!-~]{32,256}$/.test(value.token)) {
          throw new Error('Invalid saved backend connection.')
        }
        setConnection({ url, token: value.token, cacheId: value.cacheId })
        setConnectionStatus('saved')
      } catch {
        if (isCurrent()) setConnectionStatus('unavailable')
      } finally {
        reading = false
      }
    }

    void restoreConnection()
    const listener = AppState.addEventListener('change', state => {
      if (state === 'active') void restoreConnection()
    })
    return () => { mounted = false; listener.remove() }
  }, [connectionRetry, connectionSaved])

  async function remove(ids: string[]) {
    if (!ready) throw new Error('Wait for meeting history to finish loading.')
    if (ids.some(id => inUse.current.has(id) || ('meetingId' in recorder.recording && recorder.recording.meetingId === id))) {
      throw new Error('A selected meeting is in use. Finish recording, editing or processing it before deleting.')
    }
    for (const id of ids) inUse.current.add(id)
    try {
      await enqueue(async () => {
        await cleanDeletions()
        const withRecovered = recoverSegments(historyRef.current, await device?.recoverRecordings() ?? [])
        const queue = planMeetingDeletion(withRecovered, ids)
        if (!queue.length) return
        await AsyncStorage.setItem(deletionKey, JSON.stringify(queue))
        deletions.current = queue
        setDeletionPending(true)
        await cleanDeletions()
      })
    } finally { for (const id of ids) inUse.current.delete(id) }
  }

  return <Context.Provider value={{
    ...recorder, history, ready, error, historyNotice, deletionPending, connection, connectionStatus,
    retryConnection: () => {
      setConnectionStatus('loading')
      setConnectionRetry(value => value + 1)
    },
    connect: async value => {
      if (!device) throw new Error('Keychain is unavailable in this build.')
      const saved = value ? { ...value, cacheId: makeId() } : null
      await device.writeConnection(saved ? JSON.stringify(saved) : null)
      connectionRevision.current++
      setConnection(saved ?? emptyConnection)
      setConnectionStatus(value ? 'saved' : 'missing')
    },
    createNotes: async title => {
      if (!ready) throw new Error('Wait for meeting history to load.')
      const id = makeId()
      const meeting: Meeting = {
        id, title: title.trim() || 'Meeting notes', startedAt: Date.now(), durationMs: 0, status: 'pending',
      }
      await enqueue(() => writeHistory(mergeRecordings(historyRef.current, [meeting])))
      return id
    },
    patch: (id, values) => enqueue(async () => {
      if (!historyRef.current.some(meeting => meeting.id === id)) throw new Error('This meeting is no longer available.')
      await writeHistory(historyRef.current.map(meeting => meeting.id === id ? { ...meeting, ...values } : meeting))
    }),
    claimMeeting: id => {
      if (inUse.current.has(id) || deletions.current.some(entry => entry.id === id)) return false
      inUse.current.add(id)
      return true
    },
    releaseMeeting: id => { inUse.current.delete(id) },
    deleteMeetings: remove,
    retryDeletions: () => enqueue(cleanDeletions),
  }}>{children}</Context.Provider>
}

export function useMeetingSession() {
  const session = useContext(Context)
  if (!session) throw new Error('MeetingProvider required')
  return session
}
