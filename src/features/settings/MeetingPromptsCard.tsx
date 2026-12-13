import { useEffect, useRef, useState } from 'react'
import { defaultMeetingPrompts, summaryFormatInstruction, summaryPromptLimit, transcriptionPromptLimit, type MeetingPrompts } from '../../../backend/meeting-prompts'
import { Action, Card, Label } from '../../ui/components'
import { ErrorText, Field } from '../../ui/Fields'
import { MeetingAction } from '../meetings/MeetingControls'
import { readMeetingPrompts, saveMeetingPrompts } from '../meetings/prompts'

export function MeetingPromptsCard() {
  const [draft, setDraft] = useState<MeetingPrompts | null>(null)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [loadingAttempt, setLoadingAttempt] = useState(0)
  const [saving, setSaving] = useState(false)
  const inFlight = useRef(false)

  useEffect(() => {
    let mounted = true
    void readMeetingPrompts().then(value => { if (mounted) setDraft(value) }).catch(() => {
      if (mounted) setError('Could not load the meeting prompts.')
    })
    return () => { mounted = false }
  }, [loadingAttempt])

  async function save(value: MeetingPrompts) {
    if (inFlight.current) return
    inFlight.current = true
    setSaving(true)
    setError('')
    setMessage('')
    try {
      setDraft(await saveMeetingPrompts(value))
      setMessage('Prompts saved on this iPhone.')
    } catch {
      setError('Could not save the prompts. Your edits are still here.')
    } finally {
      inFlight.current = false
      setSaving(false)
    }
  }

  return <Card>
    <Label variant="heading">Meeting prompts</Label>
    {draft ? <>
      <Field label="Transcription prompt" value={draft.transcription} maxLength={transcriptionPromptLimit} multiline editable={!saving}
        onChange={transcription => { setDraft({ ...draft, transcription }); setMessage('') }} />
      <Label variant="caption" tone="muted">Sent with the audio. Add names, acronyms, or spelling hints. Leave blank for automatic transcription. Up to {transcriptionPromptLimit} characters.</Label>
      <Field label="Summary prompt" value={draft.summary} maxLength={summaryPromptLimit} multiline editable={!saving}
        onChange={summary => { setDraft({ ...draft, summary }); setMessage('') }} />
      <Label variant="caption" tone="muted">Sent with the transcript text. Clear the field to use the default instructions. Up to {summaryPromptLimit} characters.</Label>
      <Label variant="caption" tone="muted">Required format · {summaryFormatInstruction}</Label>
      <Action title="Save prompts" icon="checkmark-outline" disabled={saving} onPress={() => void save(draft)} />
      <MeetingAction title="Restore default prompts" icon="refresh-outline" disabled={saving} onPress={() => void save(defaultMeetingPrompts)} />
    </> : error ? <Action title="Retry loading prompts" icon="refresh-outline" onPress={() => {
      setError('')
      setLoadingAttempt(attempt => attempt + 1)
    }} /> : <Label tone="muted">Loading prompts…</Label>}
    <ErrorText message={error} />
    {!!message && <Label variant="caption" tone="muted">{message}</Label>}
  </Card>
}
