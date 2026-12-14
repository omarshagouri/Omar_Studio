import { fetch } from 'expo/fetch'
import { File } from 'expo-file-system'

export type Connection = { url: string; token: string; cacheId?: string }
export type Notes = { summary: string; decisions: string[]; actions: string[] }
export type AnalysisKind = 'meeting' | 'task' | 'general'
export const defaultBackend = 'https://ampcorex-omar-api.pages.dev'
export const maximumAudioBytes = 16 * 1024 * 1024

export function normalizeBackendUrl(input: string) {
  try {
    const url = new URL(input.trim())
    if (url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash && url.pathname === '/') {
      return url.origin
    }
  } catch { /* invalid endpoint */ }
  return null
}

export function supportsMeetingFallback(url: string) {
  const base = normalizeBackendUrl(url)
  return base === defaultBackend || base === 'https://omar-api.ampcorex.com'
}

async function request(connection: Connection, path: string, body: string | File | null, contentType: string | undefined,
  { acceptSilence = false, allowFallback = false, timeoutMs = 180_000, transcriptionPrompt = '' } = {}): Promise<unknown> {
  const base = normalizeBackendUrl(connection.url)
  if (!base || !connection.token) throw new Error('Connect your private backend in Settings first.')
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetch(base + path, {
      method: body === null ? 'GET' : 'POST', signal: controller.signal, redirect: 'error', credentials: 'omit',
      headers: {
        Authorization: 'Bearer ' + connection.token, ...(contentType && { 'Content-Type': contentType }),
        ...(allowFallback && supportsMeetingFallback(base) && { 'X-Omar-AI-Fallback': 'cloudflare' }),
        ...(transcriptionPrompt && { 'X-Omar-Transcription-Prompt': encodeURIComponent(transcriptionPrompt) }),
      },
      body: body ?? undefined,
    })
    const value = await response.json().catch(() => null) as { error?: unknown; code?: unknown } | null
    if (!response.ok) {
      if (acceptSilence && response.status === 422 && (value?.code === 'no_speech' || value?.error === 'No speech was transcribed.')) {
        return { text: '' }
      }
      if (response.status === 401) throw new Error('Backend access was denied. Check your token in Settings.')
      throw new Error(typeof value?.error === 'string' && value.error.length < 240 ? value.error : 'The backend could not process this request.')
    }
    return value
  } catch (error) {
    if (controller.signal.aborted) throw new Error('Processing timed out. You can retry from this meeting.')
    throw error
  } finally {
    clearTimeout(timeout)
  }
}

export async function getMeetingEmailRecipient(connection: Connection): Promise<string> {
  const value = await request(connection, '/v1/meeting-email-recipient', null, undefined, { timeoutMs: 12_000 }) as
    { recipient?: unknown } | null
  if (typeof value?.recipient !== 'string' || !/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(value.recipient)) {
    throw new Error('The backend did not return a valid email recipient.')
  }
  return value.recipient
}

export async function transcribe(connection: Connection, uri: string,
  { acceptSilence = false, allowFallback = false, prompt = '' } = {}): Promise<string> {
  const file = new File(uri)
  if (!file.exists || file.size === 0) throw new Error('Local recording could not be located.')
  if (file.size > maximumAudioBytes) throw new Error('This recording exceeds the 16 MB upload limit.')
  const value = await request(connection, '/v1/transcribe', file, 'audio/mp4', {
    acceptSilence, allowFallback, transcriptionPrompt: prompt,
  }) as { text?: unknown } | null
  if (typeof value?.text !== 'string' || (!acceptSilence && !value.text.trim())) throw new Error('No transcript was returned.')
  return acceptSilence ? value.text.trim() : value.text
}

export async function analyze(connection: Connection, text: string, kind: AnalysisKind,
  { allowFallback = false, systemPrompt }: { allowFallback?: boolean; systemPrompt?: string } = {}): Promise<Notes> {
  const value = await request(connection, '/v1/analyze', JSON.stringify({ kind, text, systemPrompt }),
    'application/json', { allowFallback }) as Partial<Notes> | null
  if (!value || typeof value.summary !== 'string' || !Array.isArray(value.decisions) || !Array.isArray(value.actions) ||
      !value.decisions.every(item => typeof item === 'string') || !value.actions.every(item => typeof item === 'string')) {
    throw new Error('The backend returned invalid meeting notes.')
  }
  return { summary: value.summary, decisions: value.decisions, actions: value.actions }
}
