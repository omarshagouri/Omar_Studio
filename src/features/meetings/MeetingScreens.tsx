import { useRef, useState } from 'react'
import { Alert, Share } from 'react-native'
import type { NativeStackScreenProps } from '@react-navigation/native-stack'
import type { StudioRoutes } from '../../app/routes'
import { Action, Card, Label, NavigationRow, Screen } from '../../ui/components'
import { ErrorText, Field } from '../../ui/Fields'
import type { Notes } from '../../workspace/api'
import { addFollowUps } from '../../workspace/model'
import { useWorkspace } from '../../workspace/Workspace'
import { device } from '../../workspace/native'
import { previewRecording } from './audio'
import { formatDuration, formatMeetingDate, formatNotes, recordingSegments, searchMeetings } from './model'
import { processMeeting } from './processing'
import { useMeetingSession } from './session'

function confirmDeletion(title: string, remove: () => Promise<void>) {
  Alert.alert(title, 'The selected meetings, recordings, transcripts and summaries will be permanently removed from Omar Studio.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Delete', style: 'destructive', onPress: () => void remove().catch(reason => {
      Alert.alert('Could not finish deleting', reason instanceof Error ? reason.message : 'Try deleting again from Meeting history.')
    }) },
  ])
}

export function MeetingsScreen({ navigation }: NativeStackScreenProps<StudioRoutes, 'Meetings'>) {
  const { history, recording, start, pause, resume, stop, createNotes, busy, ready, error, recordingError, recordingNotice,
    deleteMeetings, deletionPending, historyNotice, retryDeletions } = useMeetingSession()
  const [title, setTitle] = useState('')
  const [consent, setConsent] = useState(false)
  const [query, setQuery] = useState('')
  const [creating, setCreating] = useState(false)
  const [selecting, setSelecting] = useState(false)
  const [selected, setSelected] = useState<string[]>([])
  const [deleting, setDeleting] = useState(false)
  const deleteLock = useRef(false)
  const active = recording.state !== 'idle'
  const saved = active ? history.filter(meeting => meeting.id !== recording.meetingId) : history
  const visible = searchMeetings(saved, query)
  const selectedIds = saved.filter(meeting => selected.includes(meeting.id)).map(meeting => meeting.id)

  async function remove(ids: string[]) {
    if (deleteLock.current) return
    deleteLock.current = true
    setDeleting(true)
    try {
      await deleteMeetings(ids)
      setSelected([])
      setSelecting(false)
    } finally { deleteLock.current = false; setDeleting(false) }
  }

  return <Screen>
    <Label variant="title">AI Meeting Assistant</Label>
    <Card>
      <Label variant="heading">{active ? 'Meeting in progress' : 'Record a meeting'}</Label>
      <Label variant="timer">{formatDuration(recording.elapsedMs)}</Label>
      {active ? <>
        <Label tone={recording.state === 'interrupted' ? 'danger' : 'muted'}>
          {recording.state === 'interrupted' ? 'Recording interrupted' :
            recording.state === 'paused' ? 'Paused' : 'Recording'}
        </Label>
        {recording.state === 'recording' && <Action title="Pause" icon="pause" onPress={() => void pause()} disabled={busy} />}
        {recording.state !== 'recording' && <Action title="Resume recording" icon="play" onPress={() => void resume()} disabled={busy} />}
        <Action title="Stop and save" icon="stop" disabled={busy} onPress={() => void stop().then(() => setConsent(false))} />
      </> : <>
        <Label tone="muted">Record for up to two hours. Keep Omar Studio open for automatic recording segments. Audio stays on this iPhone until you process it.</Label>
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
      <ErrorText message={recordingError} />
      {!!recordingNotice && <Label tone="muted">{recordingNotice}</Label>}
    </Card>
    <Label variant="heading">Meeting history</Label>
    {!!historyNotice && <Label tone="muted">{historyNotice}</Label>}
    <Field label="Search titles, transcripts and summaries" value={query} onChange={setQuery} />
    {deletionPending && <Card>
      <Label tone="muted">Some selected audio files are still pending removal.</Label>
      <Action title="Finish deleting" icon="refresh-outline" disabled={deleting || !ready} onPress={() => {
        void retryDeletions().catch(() => Alert.alert('Could not finish deleting', 'Unlock your iPhone and try again.'))
      }} />
    </Card>}
    {!!saved.length && <>
      <Action title={selecting ? 'Cancel selection' : 'Select meetings'} icon={selecting ? 'close-outline' : 'checkbox-outline'}
        disabled={deleting} onPress={() => { setSelecting(value => !value); setSelected([]) }} />
      {selecting && <Action title={`Delete selected (${selectedIds.length})`} icon="trash-outline" disabled={!selectedIds.length || deleting}
        onPress={() => confirmDeletion(`Delete ${selectedIds.length} selected ${selectedIds.length === 1 ? 'meeting' : 'meetings'}?`, () => remove(selectedIds))} />}
      <Action title="Delete all saved meetings" icon="trash-outline" disabled={deleting || !ready}
        onPress={() => confirmDeletion(`Delete all ${saved.length} saved ${saved.length === 1 ? 'meeting' : 'meetings'}?`, () => remove(saved.map(meeting => meeting.id)))} />
    </>}
    {!visible.length && <Label tone="muted">{query.trim() ? 'No matching meetings.' : 'No saved meetings yet.'}</Label>}
    {visible.map(meeting => selecting ? <Action key={meeting.id}
      title={`${selected.includes(meeting.id) ? 'Deselect' : 'Select'} ${meeting.title}`}
      icon={selected.includes(meeting.id) ? 'checkbox-outline' : 'square-outline'} disabled={deleting}
      onPress={() => setSelected(items => items.includes(meeting.id) ? items.filter(id => id !== meeting.id) : [...items, meeting.id])} />
      : <NavigationRow key={meeting.id} title={meeting.title}
      subtitle={formatMeetingDate(meeting.startedAt) + ' · ' +
        (meeting.notes ? 'Summary ready' : meeting.transcript ? 'Transcript saved' : recordingSegments(meeting).length ? 'Audio saved' : 'Saved meeting')}
      icon="document-text-outline" onPress={() => navigation.navigate('MeetingDetails', { meetingId: meeting.id })} />)}
  </Screen>
}

const blankNotes: Notes = { summary: '', decisions: [], actions: [] }
const noteLines = (value: string) => value.split('\n').map(line => line.trim()).filter(Boolean)

export function MeetingDetailsScreen({ route, navigation }: NativeStackScreenProps<StudioRoutes, 'MeetingDetails'>) {
  const { history, patch, connection, claimMeeting, releaseMeeting, deleteMeetings, recording } = useMeetingSession()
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
    if (locked.current || !claimMeeting(id)) return
    locked.current = true
    setProgress(status)
    setMessage('')
    setError('')
    try { await action() }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Request failed. Your saved meeting is still available.') }
    finally { locked.current = false; releaseMeeting(id); setProgress('') }
  }

  function editNotes(notes: Notes) {
    setDraft({ summary: notes.summary, decisions: notes.decisions.join('\n'), actions: notes.actions.join('\n') })
  }

  const notes = meeting.notes
  const parts = recordingSegments(meeting)
  const transcribedParts = parts.filter(part => part.transcript !== undefined).length
  const busy = !!progress
  return <Screen>
    <Label variant="title">{meeting.title}</Label>
    <Label tone="muted">{formatMeetingDate(meeting.startedAt)} · {formatDuration(meeting.durationMs)}</Label>
    {!!parts.length && <Card>
      <Label variant="heading">Recording</Label>
      {recording.state !== 'idle' && <Label tone="muted">Finish the active recording before playing audio.</Label>}
      {parts.map((part, index) => {
        const title = parts.length === 1 ? 'Recording' : `Part ${index + 1}`
        return <Action key={part.id} title={`Play ${title.toLowerCase()} · ${formatDuration(part.durationMs)}`} icon="play-outline"
          disabled={busy || recording.state !== 'idle'} onPress={() => void run('Opening recording…', () => previewRecording(part.id, title))} />
      })}
    </Card>}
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
        <Label>{meeting.transcript || (parts.length ? 'Recording saved on this iPhone.' : 'Add notes or paste a transcript.')}</Label>
        {!meeting.transcript && transcribedParts > 0 && <Label tone="muted">Transcription saved for {transcribedParts} of {parts.length} parts.</Label>}
        <Action title={meeting.transcript ? 'Edit transcript' : 'Add transcript'} icon="create-outline" disabled={busy}
          onPress={() => setTranscriptDraft(meeting.transcript ?? '')} />
        {(parts.length > 0 || meeting.transcript) && <>
          <Label variant="caption" tone="muted">AI processing sends the selected content to your private backend.</Label>
          <Action title={meeting.transcript ? (notes ? 'Regenerate AI summary' : 'Generate AI summary') : 'Transcribe and summarize'} icon="sparkles-outline"
            disabled={busy || draft !== null} onPress={() => void run('Preparing…', async () => {
              await processMeeting(meeting, connection, patch, setProgress)
              setMessage('Summary saved.')
            })} />
        </>}
      </>}
    </Card>
    <Action title="Delete meeting" icon="trash-outline" disabled={busy} onPress={() => confirmDeletion(`Delete ${meeting.title}?`, async () => {
      await deleteMeetings([id])
      navigation.goBack()
    })} />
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
