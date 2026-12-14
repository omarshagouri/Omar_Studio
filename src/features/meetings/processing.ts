import { analyze, transcribe, type Connection } from '../../workspace/api'
import { recordingFile } from './audio'
import { formatNotes, recordingSegments, transcriptSections, type Meeting } from './model'
import { readMeetingPrompts } from './prompts'

type SaveMeeting = (id: string, values: Partial<Meeting>) => Promise<void>
type Progress = (message: string) => void

async function transcribeAudio(item: Meeting, connection: Connection, save: SaveMeeting, progress: Progress, prompt: string, replace = false) {
  const parts = [...recordingSegments(item)]
  if (!parts.length) throw new Error('Add a transcript or record a meeting first.')
  for (const [index, part] of parts.entries()) {
    if (!replace && part.transcript !== undefined) continue
    progress(`Transcribing part ${index + 1} of ${parts.length}…`)
    const text = await transcribe(connection, recordingFile(part.id).uri, { acceptSilence: true, allowFallback: true, prompt })
    parts[index] = { ...part, transcript: text }
    // During a replacement, keep the existing transcript and checkpoints until the whole replacement succeeds.
    if (!replace) await save(item.id, { segments: [...parts] })
  }
  const transcript = parts.map(part => part.transcript).filter(Boolean).join('\n\n')
  if (!transcript) throw new Error('No speech was detected. The audio is saved and you can add a transcript manually.')
  await save(item.id, { transcript, ...(replace && { segments: parts }) })
  return transcript
}

export async function retranscribeMeeting(item: Meeting, connection: Connection, save: SaveMeeting, progress: Progress) {
  const prompts = await readMeetingPrompts()
  await transcribeAudio(item, connection, save, progress, prompts.transcription, true)
}

export async function processMeeting(
  item: Meeting,
  connection: Connection,
  save: SaveMeeting,
  progress: Progress,
) {
  const prompts = await readMeetingPrompts()
  const transcript = item.transcript?.trim() || await transcribeAudio(item, connection, save, progress, prompts.transcription)
  const options = { allowFallback: true, systemPrompt: prompts.summary }

  let sections = transcriptSections(transcript)
  while (sections.length > 1) {
    const digests: string[] = []
    for (const [index, section] of sections.entries()) {
      progress(`Summarizing section ${index + 1} of ${sections.length}…`)
      digests.push(formatNotes(await analyze(connection, section, 'meeting', options)).slice(0, 8_000))
    }
    sections = transcriptSections(digests.join('\n\n'))
  }
  progress('Generating summary, decisions and action items…')
  const notes = await analyze(connection, sections[0]!, 'meeting', options)
  await save(item.id, { notes, status: 'processed' })
}
