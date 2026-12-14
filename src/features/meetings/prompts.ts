import AsyncStorage from '@react-native-async-storage/async-storage'
import { defaultMeetingPrompts, legacySummaryPromptLimit, summaryPromptFromGuidance, summaryPromptLimit, transcriptionPromptLimit, type MeetingPrompts } from '../../../backend/meeting-prompts'

const legacyKey = 'omar-studio.meeting-prompts.v1'
const key = 'omar-studio.meeting-prompts.v2'

function parsePrompts(stored: string | null, limit: number): MeetingPrompts | null {
  if (!stored) return null
  try {
    const value = JSON.parse(stored) as Partial<MeetingPrompts> | null
    if (typeof value?.transcription === 'string' && value.transcription.length <= transcriptionPromptLimit &&
        typeof value.summary === 'string' && value.summary.length <= limit) {
      return { transcription: value.transcription, summary: value.summary }
    }
  } catch { /* Fall back if settings can no longer be read as JSON. */ }
  return null
}

export async function readMeetingPrompts(): Promise<MeetingPrompts> {
  const current = parsePrompts(await AsyncStorage.getItem(key), summaryPromptLimit)
  if (current) return current
  const legacy = parsePrompts(await AsyncStorage.getItem(legacyKey), legacySummaryPromptLimit)
  return legacy ? { ...legacy, summary: summaryPromptFromGuidance(legacy.summary) } : defaultMeetingPrompts
}

export async function saveMeetingPrompts(value: MeetingPrompts): Promise<MeetingPrompts> {
  if (value.transcription.length > transcriptionPromptLimit || value.summary.length > summaryPromptLimit) {
    throw new Error('Shorten the prompt before saving.')
  }
  await AsyncStorage.setItem(key, JSON.stringify(value))
  return value
}
