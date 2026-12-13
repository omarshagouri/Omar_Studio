import { analyze, transcribe, type Connection } from '../../workspace/api'
import { recordingFile } from './audio'
import { formatNotes, recordingSegments, transcriptSections, type Meeting } from './model'

export async function processMeeting(
  item: Meeting,
  connection: Connection,
  save: (id: string, values: Partial<Meeting>) => Promise<void>,
  progress: (message: string) => void,
) {
  let transcript = item.transcript?.trim()
  if (!transcript) {
    const parts = [...recordingSegments(item)]
    if (!parts.length) throw new Error('Add a transcript or record a meeting first.')
    // Checkpoint each fragment so retry can continue from the first unfinished recording.
    for (const [index, part] of parts.entries()) {
      if (part.transcript !== undefined) continue
      progress(`Transcribing part ${index + 1} of ${parts.length}…`)
      const text = await transcribe(connection, recordingFile(part.id).uri, true, true)
      parts[index] = { ...part, transcript: text }
      await save(item.id, { segments: [...parts] })
    }
    transcript = parts.map(part => part.transcript).filter(Boolean).join('\n\n')
    if (!transcript) throw new Error('No speech was detected. The audio is saved and you can add a transcript manually.')
    await save(item.id, { transcript })
  }

  let sections = transcriptSections(transcript)
  while (sections.length > 1) {
    const digests: string[] = []
    for (const [index, section] of sections.entries()) {
      progress(`Summarizing section ${index + 1} of ${sections.length}…`)
      digests.push(formatNotes(await analyze(connection, section, 'meeting', true)).slice(0, 8_000))
    }
    sections = transcriptSections(digests.join('\n\n'))
  }
  progress('Generating summary, decisions and action items…')
  const notes = await analyze(connection, sections[0]!, 'meeting', true)
  await save(item.id, { notes, status: 'processed' })
}
