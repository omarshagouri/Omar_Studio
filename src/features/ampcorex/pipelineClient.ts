import AsyncStorage from '@react-native-async-storage/async-storage'
import { fetch } from 'expo/fetch'
import { Platform } from 'react-native'
import { normalizeBackendUrl, type Connection } from '../../workspace/api'
import { device } from '../../workspace/native'
import { decodePipelineSnapshot, type PipelineSnapshot } from './pipeline'

const cacheKey = 'omar-studio.ampcorex-pipelines.v2'
export const pipelineNativeAvailable = Platform.OS === 'ios' && !!device
export const pipelineRefreshMs = 60_000

export async function loadPipelineCache(connection: Connection): Promise<PipelineSnapshot | null> {
  if (!pipelineNativeAvailable || !connection.token) return null
  try {
    const stored = await AsyncStorage.getItem(cacheKey)
    if (!stored) return null
    const value = JSON.parse(stored) as { endpoint?: string; cacheId?: string; snapshot?: unknown }
    if (value.cacheId !== connection.cacheId || value.endpoint !== normalizeBackendUrl(connection.url)) return null
    return decodePipelineSnapshot(value.snapshot)
  } catch { return null }
}

export async function savePipelineCache(connection: Connection, snapshot: PipelineSnapshot) {
  if (!pipelineNativeAvailable || !connection.token) return
  await AsyncStorage.setItem(cacheKey, JSON.stringify({ cacheId: connection.cacheId, endpoint: normalizeBackendUrl(connection.url), snapshot }))
}

export async function fetchPipelineSnapshot(connection: Connection, signal: AbortSignal): Promise<PipelineSnapshot> {
  if (!pipelineNativeAvailable) throw new Error('Production data is available only on the private iPhone app.')
  const base = normalizeBackendUrl(connection.url)
  if (!base || !connection.token) throw new Error('The saved backend connection is unavailable.')
  const response = await fetch(base + '/v1/ampcorex/pipelines', {
    method: 'GET', signal, redirect: 'error', credentials: 'omit',
    headers: { Authorization: 'Bearer ' + connection.token, Accept: 'application/json' },
  })
  if (response.status === 401 || response.status === 403) throw new Error('Production access denied. Check the saved backend connection.')
  if (response.status === 404) throw new Error('The backend production read endpoint is not available.')
  if (!response.ok) throw new Error('The production source could not be read. Try refreshing.')
  return decodePipelineSnapshot(await response.json())
}
