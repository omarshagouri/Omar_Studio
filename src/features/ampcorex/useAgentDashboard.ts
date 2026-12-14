import { useEffect, useState } from 'react'
import { Platform } from 'react-native'
import { fetch } from 'expo/fetch'
import { useIsFocused } from '@react-navigation/native'
import { useMeetingSession } from '../meetings/session'
import { normalizeBackendUrl, type Connection } from '../../workspace/api'
import { decodeAgentSnapshot, type AgentSnapshot } from './agents'

type Result = { connection: Connection; attempt: number; snapshot: AgentSnapshot | null; error: string }
const sample: AgentSnapshot = { syncedAt: '2026-01-01T00:00:00Z', formats: [
  { format: 'SF', inventoryLimited: false, runsAvailable: true, agents: [
    { path: 'f/ampcorex/Short_Form/example_research', name: 'Example research agent', language: 'bun', notUsed: false, lastRun: { status: 'Success', createdAt: '2026-01-01T00:00:00Z' } },
    { path: 'f/ampcorex/Short_Form/example_render', name: 'Example render agent', language: 'bun', notUsed: false, lastRun: { status: 'Failed', createdAt: '2026-01-01T00:00:00Z' } },
  ] },
  { format: 'LF', inventoryLimited: false, runsAvailable: true, agents: [
    { path: 'f/ampcorex/Long_form/example_script', name: 'Example script agent', language: 'bun', notUsed: false, lastRun: null },
    { path: 'f/ampcorex/Long_form/example_visual', name: 'Example visual agent', language: 'bun', notUsed: true, lastRun: null },
  ] },
] }

export function useAgentDashboard() {
  const { connection, connectionStatus } = useMeetingSession()
  const focused = useIsFocused()
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState<Result | null>(null)
  const preview = Platform.OS === 'web'
  const connected = Platform.OS === 'ios' && connectionStatus === 'saved' && !!connection.token
  const same = connected && result?.connection.url === connection.url && result.connection.token === connection.token && result.connection.cacheId === connection.cacheId && result.attempt === attempt
  useEffect(() => {
    if (!connected || !focused) return
    const current = { url: connection.url, token: connection.token, cacheId: connection.cacheId }
    const controller = new AbortController()
    let closed = false
    const timer = setTimeout(() => controller.abort(), 20000)
    void (async () => {
      try {
        const base = normalizeBackendUrl(current.url)
        if (!base) throw Error('Saved connection unavailable.')
        const response = await fetch(base + '/v1/ampcorex/agents', { method: 'GET', signal: controller.signal, redirect: 'error', credentials: 'omit',
          headers: { Authorization: 'Bearer ' + current.token, Accept: 'application/json' } })
        if (response.status === 401) throw Error('Agent access denied.')
        if (response.status === 404 || response.status === 405) throw Error('Agent backend update is not yet available.')
        if (!response.ok) throw Error('Agent inventory unavailable. Windmill read access may be missing.')
        const snapshot = decodeAgentSnapshot(await response.json())
        if (!closed) setResult({ connection: current, attempt, snapshot, error: '' })
      } catch (error) {
        if (!closed) setResult({ connection: current, attempt, snapshot: null, error: controller.signal.aborted ? 'Agent request timed out.' : error instanceof Error ? error.message : 'Agent request failed.' })
      } finally { clearTimeout(timer) }
    })()
    return () => { closed = true; controller.abort(); clearTimeout(timer) }
  }, [connected, focused, connection.url, connection.token, connection.cacheId, attempt])
  return { preview, connected, loading: connected && !same, snapshot: preview ? sample : same ? result?.snapshot ?? null : null,
    error: preview ? '' : same ? result?.error ?? '' : '', refresh: () => setAttempt(value => value + 1) }
}
