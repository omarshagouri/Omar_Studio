import AsyncStorage from '@react-native-async-storage/async-storage'
import { defaultMeetingPrompts, summaryPromptLimit, transcriptionPromptLimit, type MeetingPrompts } from '../../../backend/meeting-prompts'

const key = 'omar-studio.meeting-prompts.v1'

export async function readMeetingPrompts(): Promise<MeetingPrompts> {
  const stored = await AsyncStorage.getItem(key)
  if (stored) {
    try {
      const value = JSON.parse(stored) as Partial<MeetingPrompts> | null
      if (typeof value?.transcription === 'string' && value.transcription.length <= transcriptionPromptLimit &&
          typeof value.summary === 'string' && value.summary.length <= summaryPromptLimit) {
        return { transcription: value.transcription, summary: value.summary || defaultMeetingPrompts.summary }
      }
    } catch { /* Use defaults if settings can no longer be read as JSON. */ }
  }
  return defaultMeetingPrompts
}

export async function saveMeetingPrompts(value: MeetingPrompts): Promise<MeetingPrompts> {
  const next = { transcription: value.transcription.trim(), summary: value.summary.trim() || defaultMeetingPrompts.summary }
  if (next.transcription.length > transcriptionPromptLimit || next.summary.length > summaryPromptLimit) {
    throw new Error('Shorten the prompt before saving.')
  }
  await AsyncStorage.setItem(key, JSON.stringify(next))
  return next
}
