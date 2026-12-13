import { useRef, useState } from 'react'
import { Alert, Share } from 'react-native'
import type { NativeStackScreenProps } from '@react-navigation/native-stack'
import type { StudioRoutes } from '../../app/routes'
import { Action, Card, Label, NavigationRow, Screen } from '../../ui/components'
import { ErrorText, Field } from '../../ui/Fields'
import { analyze, transcribe, type Notes } from '../../workspace/api'
import { addFollowUps } from '../../workspace/model'
import { useWorkspace } from '../../workspace/Workspace'
import { device } from '../../workspace/native'
import { formatDuration, formatMeetingDate, formatNotes, searchMeetings, type Meeting } from './model'
import { useMeetingSession } from './session'

export function MeetingsScreen({ navigation }: NativeStackScreenProps<StudioRoutes, 'Meetings'>) {
  const { history, recording, start, pause, resume, stop, createNotes, busy, ready, error } = useMeetingSession()
  const [title, setTitle] = useState('')
  const [consent, setConsent] = useState(false)
  const [query, setQuery] = useState('')
  const [creating, setCreating] = useState(false)
  const active = recording.state !== 'idle'
  const visible = searchMeetings(history, query)

  return <Screen>
    <Label variant="title">AI Meeting Assistant</Label>
    <Card>
      <Label variant="heading">{active ? 'Meeting in progress' : 'Record a meeting'}</Label>
      <Label variant="timer">{formatDuration(recording.elapsedMs)}</Label>
      {active ? <>
        <Label tone={recording.state === 'interrupted' ? 'danger' : 'muted'}>
          {recording.state === 'interrupted' ? 'Recording ended or was interrupted. Stop to save the audio captured.' :
            recording.state === 'paused' ? 'Paused' : 'Recording'}
        </Label>
        {recording.state === 'recording' && <Action title="Pause" icon="pause" onPress={() => void pause()} disabled={busy} />}
        {recording.state === 'paused' && <Action title="Resume" icon="play" onPress={() => void resume()} disabled={busy} />}
        <Action title="Stop and save" icon="stop" disabled={busy} onPress={() => void stop().then(() => setConsent(false))} />
      </> : <>
        <Label tone="muted">Up to 40 minutes per recording. Audio stays on this iPhone until you choose to process it.</Label>
        <Field label="Meeting title (optional)" value={title} onChange={setTitle} />
        <Action title={consent ? 'Participants informed' : 'Confirm participants are informed'} icon="shield-checkmark-outline"
          onPress={() => setConsent(value => !value)} disabled={busy} />
        <Action title="Start recording" icon="mic" disabled={busy || !ready || !consent} onPress={() => void start(title)} />
        <Action title="Add meeting notes" icon="document-text-outline" disabled={busy || creating || !ready} onPress={() => {
          setCreating(true)
          void createNotes(title).then(meetingId => {
            setTitle('')
            navigation.navigate('MeetingDetails', { meetingId })
          }).catch(() => Alert.alert('Could not save the meeting', 'Keep the app open and try again.'))
            .finally(() => setCreating(false))
        }} />
      </>}
      <ErrorText message={error} />
    </Card>
    <Label variant="heading">Meeting history</Label>
    <Field label="Search titles, transcripts and summaries" value={query} onChange={setQuery} />
    {!visible.length && <Label tone="muted">{query.trim() ? 'No matching meetings.' : 'No saved meetings yet.'}</Label>}
    {visible.map(meeting => <NavigationRow key={meeting.id} title={meeting.title}
      subtitle={formatMeetingDate(meeting.startedAt) + ' · ' +
        (meeting.notes ? 'Summary ready' : meeting.transcript ? 'Transcript saved' : meeting.audioUri ? 'Audio saved' : 'Saved meeting')}
      icon="document-text-outline" onPress={() => navigation.navigate('MeetingDetails', { meetingId: meeting.id })} />)}
  </Screen>
}

const processing = new Set<string>()
const blankNotes: Notes = { summary: '', decisions: [], actions: [] }
const noteLines = (value: string) => value.split('\n').map(line => line.trim()).filter(Boolean)

export function MeetingDetailsScreen({ route }: NativeStackScreenProps<StudioRoutes, 'MeetingDetails'>) {
  const { history, patch, connection } = useMeetingSession()
  const { change, ready: workspaceReady } = useWorkspace()
  const meeting = history.find(item => item.id === route.params.meetingId)
  const id = route.params.meetingId
  const [progress, setProgress] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [transcriptDraft, setTranscriptDraft] = useState<string | null>(null)
  const [draft, setDraft] = useState<{ summary: string; decisions: string; actions: string } | null>(null)
  const locked = useRef(false)
  if (!meeting) return <Screen><Label>Meeting unavailable.</Label></Screen>

  async function run(status: string, action: () => Promise<void>) {
    if (processing.has(id) || locked.current) return
    processing.add(id)
    locked.current = true
    setProgress(status)
    setMessage('')
    setError('')
    try { await action() }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Request failed. Your saved meeting is still available.') }
    finally { locked.current = false; processing.delete(id); setProgress('') }
  }

  async function process(item: Meeting) {
    let transcript = item.transcript
    if (!transcript?.trim()) {
      if (!item.audioUri) throw new Error('Add a transcript or record a meeting first.')
      setProgress('Transcribing audio…')
      transcript = await transcribe(connection, item.audioUri)
      await patch(item.id, { transcript })
    }
    setProgress('Generating summary and action items…')
    const notes = await analyze(connection, transcript, 'meeting')
    await patch(item.id, { notes, status: 'processed' })
    setMessage('Summary saved.')
  }

  function editNotes(notes: Notes) {
    setDraft({ summary: notes.summary, decisions: notes.decisions.join('\n'), actions: notes.actions.join('\n') })
  }

  const notes = meeting.notes
  const busy = !!progress
  return <Screen>
    <Label variant="title">{meeting.title}</Label>
    <Label tone="muted">{formatMeetingDate(meeting.startedAt)} · {formatDuration(meeting.durationMs)}</Label>
    <Card>
      <Label variant="heading">Transcript</Label>
      {transcriptDraft !== null ? <>
        <Field label="Transcript or meeting notes" value={transcriptDraft} onChange={setTranscriptDraft} multiline editable={!busy} />
        <Action title="Save transcript" icon="checkmark-outline" disabled={busy} onPress={() => void run('Saving…', async () => {
          await patch(id, { transcript: transcriptDraft.trim() })
          setTranscriptDraft(null)
          setMessage('Transcript saved.')
        })} />
        <Action title="Cancel transcript edit" icon="close-outline" disabled={busy} onPress={() => setTranscriptDraft(null)} />
      </> : <>
        <Label>{meeting.transcript || (meeting.audioUri ? 'Recording saved on this iPhone.' : 'Add notes or paste a transcript.')}</Label>
        <Action title={meeting.transcript ? 'Edit transcript' : 'Add transcript'} icon="create-outline" disabled={busy}
          onPress={() => setTranscriptDraft(meeting.transcript ?? '')} />
        {(meeting.audioUri || meeting.transcript) && !notes && <>
          <Label variant="caption" tone="muted">AI processing sends the selected content to your private backend.</Label>
          <Action title={meeting.transcript ? 'Generate AI summary' : 'Transcribe and summarize'} icon="sparkles-outline"
            disabled={busy || draft !== null} onPress={() => void run('Preparing…', () => process(meeting))} />
        </>}
      </>}
    </Card>
    <Card>
      <Label variant="heading">Summary</Label>
      {draft ? <>
        <Field label="Meeting summary" value={draft.summary} onChange={summary => setDraft({ ...draft, summary })} multiline editable={!busy} />
        <Field label="Decisions, one per line" value={draft.decisions} onChange={decisions => setDraft({ ...draft, decisions })} multiline editable={!busy} />
        <Field label="Action items, one per line" value={draft.actions} onChange={actions => setDraft({ ...draft, actions })} multiline editable={!busy} />
        <Action title="Save summary" icon="checkmark-outline" disabled={busy} onPress={() => void run('Saving…', async () => {
          await patch(id, { notes: { summary: draft.summary.trim(), decisions: noteLines(draft.decisions), actions: noteLines(draft.actions) }, status: 'processed' })
          setDraft(null)
          setMessage('Summary saved.')
        })} />
        <Action title="Cancel summary edit" icon="close-outline" disabled={busy} onPress={() => setDraft(null)} />
      </> : <>
        {notes && <Label>{formatNotes(notes)}</Label>}
        <Action title={notes ? 'Edit summary' : 'Write summary offline'} icon="create-outline" disabled={busy} onPress={() => editNotes(notes ?? blankNotes)} />
        {notes && <>
          <Action title="Copy notes" icon="copy-outline" disabled={busy} onPress={() => void run('Copying…', async () => {
            if (!device) throw new Error('Clipboard unavailable.')
            await device.copyText(formatNotes(notes))
            setMessage('Copied on this iPhone.')
          })} />
          <Action title="Share notes" icon="share-outline" disabled={busy} onPress={() => void run('Sharing…', async () => {
            await Share.share({ message: formatNotes(notes), title: meeting.title })
          })} />
          {!!notes.actions.length && <Action title="Send actions to Secretary" icon="checkmark-outline" disabled={busy || !workspaceReady}
            onPress={() => void run('Saving actions…', async () => {
              if (!await change(data => addFollowUps(data, 'Meeting ' + id, notes.actions))) throw new Error('Could not save the actions.')
              setMessage('Actions saved in Secretary.')
            })} />}
        </>}
      </>}
    </Card>
    <ErrorText message={error} />
    {(progress || message) ? <Label tone="muted">{progress || message}</Label> : null}
  </Screen>
}
