import { useCallback, useEffect, useRef, useState } from 'react'
import { AppState } from 'react-native'
import { useIsFocused } from '@react-navigation/native'
import { useMeetingSession } from '../meetings/session'
import type { Connection } from '../../workspace/api'
import { fetchPipelineSnapshot, loadPipelineCache, pipelineNativeAvailable, pipelineRefreshMs, savePipelineCache } from './pipelineClient'
import { isPipelineStale, type PipelineSnapshot } from './pipeline'

type ViewState = { connection: Connection | null; snapshot: PipelineSnapshot | null; refreshing: boolean; error: string; cached: boolean; cacheWarning: string }
const initial: ViewState = { connection: null, snapshot: null, refreshing: false, error: '', cached: false, cacheWarning: '' }
export function usePipelineDashboard(enabled: boolean) {
  const { connection, connectionStatus } = useMeetingSession()
  const focused = useIsFocused()
  const [view, setView] = useState<ViewState>(initial)
  const [clock, setClock] = useState(Date.now)
  const refreshRef = useRef<() => void>(() => {})
  const refresh = useCallback(() => refreshRef.current(), [])
  const connected = pipelineNativeAvailable && connectionStatus === 'saved' && !!connection.token
  useEffect(() => {
    let closed = false
    let pending: AbortController | null = null
    let hydrated = false
    let requested = false
    const current = { cacheId: connection.cacheId, url: connection.url, token: connection.token }
    if (!enabled || !focused || !connected) {
      refreshRef.current = () => {}
      return
    }
    async function update() {
      if (closed || AppState.currentState !== 'active') return
      if (!hydrated) { requested = true; return }
      if (pending) return
      const controller = new AbortController()
      pending = controller
      let timedOut = false
      const timer = setTimeout(() => { timedOut = true; controller.abort() }, 20000)
      setView(previous => ({ ...previous, refreshing: true, error: '' }))
      try {
        const snapshot = await fetchPipelineSnapshot(current, controller.signal)
        if (closed || controller.signal.aborted) return
        setClock(Date.now())
        setView({ connection: current, snapshot, refreshing: false, error: '', cached: false, cacheWarning: '' })
        try { await savePipelineCache(current, snapshot) }
        catch { if (!closed) setView(previous => ({ ...previous, cacheWarning: 'Live data loaded, but offline storage could not be updated.' })) }
      } catch (reason) {
        if (!closed) {
          const message = timedOut ? 'Production refresh timed out.' : reason instanceof Error ? reason.message : 'Production refresh failed.'
          setView(previous => ({ ...previous, refreshing: false, error: message }))
        }
      } finally {
        clearTimeout(timer)
        if (pending === controller) pending = null
        if (!closed) setView(previous => ({ ...previous, refreshing: false }))
      }
    }
    refreshRef.current = () => void update()
    void (async () => {
      const cached = await loadPipelineCache(current)
      if (closed) return
      setClock(Date.now())
      setView({ ...initial, connection: current, snapshot: cached, cached: !!cached })
      hydrated = true
      if (requested || AppState.currentState === 'active') void update()
    })()
    const app = AppState.addEventListener('change', state => {
      if (state === 'active') { setClock(Date.now()); void update() }
    })
    const interval = setInterval(() => { setClock(Date.now()); void update() }, pipelineRefreshMs)
    return () => {
      closed = true
      pending?.abort()
      refreshRef.current = () => {}
      app.remove()
      clearInterval(interval)
    }
  }, [enabled, focused, connected, connection.url, connection.token, connection.cacheId])
  const sameConnection = connected && view.connection?.url === connection.url && view.connection.token === connection.token && view.connection.cacheId === connection.cacheId
  const visible = sameConnection ? view : initial
  const snapshot = visible.snapshot
  return { ...visible, snapshot, connected, connectionStatus, available: pipelineNativeAvailable, refresh,
    stale: !!snapshot && (visible.cached || !!visible.error || isPipelineStale(snapshot.syncedAt, clock)) }
}
