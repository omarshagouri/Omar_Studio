import AsyncStorage from '@react-native-async-storage/async-storage'
import { createContext, useContext, useEffect, useRef, useState, type PropsWithChildren } from 'react'
import { AppState } from 'react-native'
import { defaultBackend, normalizeBackendUrl, type Connection } from '../../workspace/api'
import { device, type AudioStatus } from '../../workspace/native'
import { makeId } from '../../workspace/model'
import { mergeRecordings, type Meeting } from './model'

const historyKey = 'omar-studio.meeting-history.v1'
const emptyConnection = { url: defaultBackend, token: '' }
type ConnectionStatus = 'loading' | 'saved' | 'missing' | 'unavailable'
type Recording = AudioStatus | { state: 'idle'; elapsedMs: 0 }
const idle = { state: 'idle', elapsedMs: 0 } as const
type Session = {
  history: Meeting[]; recording: Recording; busy: boolean; ready: boolean; error: string
  connection: Connection; connectionStatus: ConnectionStatus
  connect: (connection: Connection | null) => Promise<void>
  retryConnection: () => void
  createNotes: (title: string) => Promise<string>
  start: (title: string) => Promise<void>; pause: () => Promise<void>
  resume: () => Promise<void>; stop: () => Promise<void>
  patch: (id: string, values: Partial<Meeting>) => Promise<void>
}
const Context = createContext<Session | null>(null)

export function MeetingProvider({ children }: PropsWithChildren) {
  const historyRef = useRef<Meeting[]>([])
  const writes = useRef(Promise.resolve())
  const locked = useRef(false)
  const active = useRef(false)
  const [history, setHistory] = useState<Meeting[]>([])
  const [recording, setRecording] = useState<Recording>(idle)
  const [busy, setBusy] = useState(false)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const [connection, setConnection] = useState<Connection>(emptyConnection)
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('loading')
  const [connectionRetry, setConnectionRetry] = useState(0)
  const connectionRevision = useRef(0)
  const connectionSaved = connectionStatus === 'saved'

  async function persist(next: Meeting[]) {
    historyRef.current = next
    setHistory(next)
    const write = writes.current.then(async () => {
      await AsyncStorage.setItem(historyKey, JSON.stringify(next))
      await device?.acknowledgeRecordings(next.filter(m => m.audioUri).map(m => m.id))
    })
    writes.current = write.catch(() => {})
    await write
  }

  useEffect(() => {
    let mounted = true
    async function restore() {
      try {
        const stored = await AsyncStorage.getItem(historyKey)
        const saved: Meeting[] = stored ? JSON.parse(stored) : []
        if (!Array.isArray(saved)) throw new Error('Invalid meeting history.')
        const recovered = await device?.recoverRecordings() ?? []
        if (!mounted) return
        const merged = mergeRecordings(saved, recovered)
        historyRef.current = merged
        setHistory(merged)
        setReady(true)
        if (recovered.length) await persist(merged)
      } catch {
        if (mounted) setError('Could not load or save local history. Existing recordings are still on this device.')
      }
    }
    void restore()
    return () => { mounted = false }
  }, [])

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
        setConnection({ url, token: value.token })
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

  const sessionOpen = recording.state !== 'idle'
  useEffect(() => {
    const recorder = device
    if (!sessionOpen || !recorder) return
    let closed = false
    async function refresh() {
      if (closed || !active.current || locked.current) return
      try {
        const status = await recorder?.status()
        if (status && !closed && active.current && !locked.current) {
          setRecording(previous => ({ ...status, elapsedMs: Math.max(previous.elapsedMs, status.elapsedMs) }))
        }
      } catch {
        if (!closed) setError('Microphone status unavailable. Stop to save the recording.')
      }
    }
    const timer = setInterval(() => void refresh(), 500)
    const listener = AppState.addEventListener('change', state => {
      if (state === 'active') void refresh()
    })
    return () => { closed = true; clearInterval(timer); listener.remove() }
  }, [sessionOpen])

  async function perform(operation: () => Promise<void>) {
    if (locked.current) return
    locked.current = true
    setBusy(true)
    setError('')
    try { await operation() }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Recording operation failed.') }
    finally { locked.current = false; setBusy(false) }
  }

  return <Context.Provider value={{
    history, recording, busy, ready, error, connection, connectionStatus,
    retryConnection: () => {
      setConnectionStatus('loading')
      setConnectionRetry(value => value + 1)
    },
    connect: async value => {
      if (!device) throw new Error('Keychain is unavailable in this build.')
      await device.writeConnection(value ? JSON.stringify(value) : null)
      connectionRevision.current++
      setConnection(value ?? emptyConnection)
      setConnectionStatus(value ? 'saved' : 'missing')
    },
    createNotes: async title => {
      if (!ready) throw new Error('Wait for meeting history to load.')
      const id = makeId()
      const meeting: Meeting = {
        id, title: title.trim() || 'Meeting notes', startedAt: Date.now(), durationMs: 0, status: 'pending',
      }
      await persist(mergeRecordings(historyRef.current, [meeting]))
      return id
    },
    start: title => perform(async () => {
      if (!ready || active.current) return
      if (!device) throw new Error('Install the Meeting Assistant IPA to use the microphone.')
      if (!await device.permission()) throw new Error('Enable microphone access for Omar Studio in iPhone Settings.')
      await device.start(title.trim() || 'Meeting ' + new Date().toLocaleDateString())
      active.current = true
      setRecording({ state: 'recording', elapsedMs: 0 })
    }),
    pause: () => perform(async () => {
      if (!active.current || !device || recording.state !== 'recording') return
      await device.pause()
      setRecording(await device.status())
    }),
    resume: () => perform(async () => {
      if (!active.current || !device || recording.state !== 'paused') return
      await device.resume()
      setRecording(await device.status())
    }),
    stop: () => perform(async () => {
      if (!active.current || !device) return
      let meeting
      try { meeting = await device.stop() }
      finally { active.current = false; setRecording(idle) }
      try { await persist(mergeRecordings(historyRef.current, [meeting])) }
      catch { throw new Error('The recording is on this device. Reopen the app to recover it if history cannot be saved.') }
    }),
    patch: (id, values) => persist(historyRef.current.map(meeting => meeting.id === id ? { ...meeting, ...values } : meeting)),
  }}>{children}</Context.Provider>
}

export function useMeetingSession() {
  const session = useContext(Context)
  if (!session) throw new Error('MeetingProvider required')
  return session
}
