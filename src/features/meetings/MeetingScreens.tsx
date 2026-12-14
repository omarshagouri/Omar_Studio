import { useRef, useState } from 'react'
import { ActivityIndicator, Alert, Linking, Share, View } from 'react-native'
import type { NativeStackScreenProps } from '@react-navigation/native-stack'
import type { StudioRoutes } from '../../app/routes'
import { Action, Card, Label, NavigationRow, Screen } from '../../ui/components'
import { ErrorText, Field } from '../../ui/Fields'
import { getMeetingEmailRecipient, supportsMeetingFallback, type Notes } from '../../workspace/api'
import { addFollowUps } from '../../workspace/model'
import { useWorkspace } from '../../workspace/Workspace'
import { device } from '../../workspace/native'
import { previewRecording } from './audio'
import { MeetingAction, MeetingActions, MeetingTabs, RecordingRow, type MeetingTab } from './MeetingControls'
import { formatDuration, formatMeetingDate, formatNotes, recordingSegments, searchMeetings, type Meeting } from './model'
import { processMeeting, retranscribeMeeting } from './processing'
import { useMeetingSession } from './session'

function confirmDeletion(title: string, remove: () => Promise<void>) {
  Alert.alert(title, 'The selected meetings, recordings, transcripts and summaries will be permanently removed from Omar Studio.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Delete', style: 'destructive', onPress: () => void remove().catch(reason => {
      Alert.alert('Could not finish deleting', reason instanceof Error ? reason.message : 'Try deleting again from Meeting history.')
    }) },
  ])
}

function promptRename(meeting: Meeting, save: (id: string, values: Partial<Meeting>) => Promise<void>) {
  Alert.prompt('Rename meeting', undefined, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Save', onPress: input => {
      const title = input?.trim()
      if (!title) {
        Alert.alert('Enter a meeting name', undefined, [{ text: 'OK', onPress: () => promptRename(meeting, save) }])
        return
      }
      if (title === meeting.title) return
      void save(meeting.id, { title }).catch(() => Alert.alert('Could not rename the meeting', 'Try again from Meeting history.'))
    } },
  ], 'plain-text', meeting.title)
}

export function MeetingsScreen({ navigation }: NativeStackScreenProps<StudioRoutes, 'Meetings'>) {
  const { history, recording, start, pause, resume, stop, createNotes, busy, ready, error, recordingError, recordingNotice,
    patch, deleteMeetings, deletionPending, historyNotice, retryDeletions } = useMeetingSession()
  const [title, setTitle] = useState('')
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
    <Label variant="title">Meetings</Label>
    <Card>
      <Label variant="heading">{active ? 'Meeting in progress' : 'Record a meeting'}</Label>
      {active ? <>
        <Label variant="timer">{formatDuration(recording.elapsedMs)}</Label>
        <Label tone={recording.state === 'interrupted' ? 'danger' : 'muted'}>
          {recording.state === 'interrupted' ? 'Recording interrupted' :
            recording.state === 'paused' ? 'Paused' : 'Recording'}
        </Label>
        {recording.state === 'recording' && <MeetingAction title="Pause" icon="pause" onPress={() => void pause()} disabled={busy} />}
        {recording.state !== 'recording' && <Action title="Resume recording" icon="play" onPress={() => void resume()} disabled={busy} />}
        <Action title="Stop and save" icon="stop" disabled={busy} onPress={() => void stop()} />
      </> : <>
        <Field label="Meeting title (optional)" value={title} onChange={setTitle} />
        <Action title="Start recording" icon="mic" disabled={busy || !ready} onPress={() => void start(title)} />
        <Label variant="caption" tone="muted">Let participants know before recording. Keep the app open for meetings up to two hours.</Label>
        <MeetingAction title="Add notes without recording" icon="document-text-outline" disabled={busy || creating || !ready} onPress={() => {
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
    {!!saved.length && <MeetingActions>
      <MeetingAction title={selecting ? 'Cancel selection' : 'Select meetings'} icon={selecting ? 'close-outline' : 'checkbox-outline'}
        disabled={deleting} onPress={() => { setSelecting(value => !value); setSelected([]) }} />
      {selecting && <MeetingAction title={`Delete selected (${selectedIds.length})`} destructive disabled={!selectedIds.length || deleting}
        onPress={() => confirmDeletion(`Delete ${selectedIds.length} selected ${selectedIds.length === 1 ? 'meeting' : 'meetings'}?`, () => remove(selectedIds))} />}
      {selecting && <MeetingAction title="Delete all saved meetings" destructive disabled={deleting || !ready}
        onPress={() => confirmDeletion(`Delete all ${saved.length} saved ${saved.length === 1 ? 'meeting' : 'meetings'}?`, () => remove(saved.map(meeting => meeting.id)))} />}
    </MeetingActions>}
    {!visible.length && <Label tone="muted">{query.trim() ? 'No matching meetings.' : 'No saved meetings yet.'}</Label>}
    {visible.map(meeting => selecting ? <Action key={meeting.id}
      title={`${selected.includes(meeting.id) ? 'Deselect' : 'Select'} ${meeting.title}`}
      icon={selected.includes(meeting.id) ? 'checkbox-outline' : 'square-outline'} disabled={deleting}
      onPress={() => setSelected(items => items.includes(meeting.id) ? items.filter(id => id !== meeting.id) : [...items, meeting.id])} />
      : <View key={meeting.id} style={{ flexDirection: 'row', alignItems: 'center' }}>
        <View style={{ flex: 1 }}>
          <NavigationRow title={meeting.title} subtitle={formatMeetingDate(meeting.startedAt) + ' · ' +
            (meeting.notes ? 'Summary ready' : meeting.transcript ? 'Transcript saved' : recordingSegments(meeting).length ? 'Audio saved' : 'Saved meeting')}
          icon="document-text-outline" onPress={() => navigation.navigate('MeetingDetails', { meetingId: meeting.id })} />
        </View>
        <MeetingAction title={`Rename meeting ${meeting.title}`} icon="pencil-outline" iconOnly disabled={deleting}
          onPress={() => promptRename(meeting, patch)} />
      </View>)}
  </Screen>
}

const blankNotes: Notes = { summary: '', decisions: [], actions: [] }
const noteLines = (value: string) => value.split('\n').map(line => line.trim()).filter(Boolean)

export function MeetingDetailsScreen({ route, navigation }: NativeStackScreenProps<StudioRoutes, 'MeetingDetails'>) {
  const { history, patch, connection, claimMeeting, releaseMeeting, deleteMeetings, recording } = useMeetingSession()
  const { change, ready: workspaceReady } = useWorkspace()
  const meeting = history.find(item => item.id === route.params.meetingId)
  const id = route.params.meetingId
  const [tab, setTab] = useState<MeetingTab>('Summary')
  const [progress, setProgress] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [needsRetry, setNeedsRetry] = useState(false)
  const [transcriptDraft, setTranscriptDraft] = useState<string | null>(null)
  const [draft, setDraft] = useState<{ summary: string; decisions: string; actions: string } | null>(null)
  const locked = useRef(false)
  if (!meeting) return <Screen><Label>Meeting unavailable.</Label></Screen>

  async function run(status: string, action: () => Promise<void>, isProcessing = false) {
    if (locked.current || !claimMeeting(id)) return
    locked.current = true
    setProgress(status)
    setMessage('')
    setError('')
    if (isProcessing) setNeedsRetry(false)
    try { await action() }
    catch (reason) {
      if (isProcessing) setNeedsRetry(true)
      setError(reason instanceof Error ? reason.message : 'Request failed. Your saved meeting is still available.')
    }
    finally { locked.current = false; releaseMeeting(id); setProgress('') }
  }

  function editNotes(notes: Notes) {
    setDraft({ summary: notes.summary, decisions: notes.decisions.join('\n'), actions: notes.actions.join('\n') })
  }

  const notes = meeting.notes
  const parts = recordingSegments(meeting)
  const transcribedParts = parts.filter(part => part.transcript !== undefined).length
  const busy = !!progress
  const canProcess = !!parts.length || !!meeting.transcript?.trim()
  const editing = draft !== null || transcriptDraft !== null
  const processTitle = needsRetry ? 'Retry AI processing' : meeting.transcript ? (notes ? 'Regenerate summary' : 'Generate summary') : 'Transcribe and summarize'
  const generate = () => void run('Preparing meeting…', async () => {
    await processMeeting(meeting, connection, patch, setProgress)
    setTab('Summary')
    setMessage('Summary saved.')
  }, true)

  return <Screen>
    <Label variant="title">{meeting.title}</Label>
    <Label variant="caption" tone="muted">{formatMeetingDate(meeting.startedAt)}{parts.length > 1 ? ` · ${formatDuration(meeting.durationMs)} total` : ''}</Label>
    <MeetingAction title="Rename meeting" icon="pencil-outline" disabled={busy || editing} onPress={() => promptRename(meeting, patch)} />
    {parts.map((part, index) => {
      const title = parts.length === 1 ? 'Recording' : `Recording part ${index + 1}`
      return <RecordingRow key={part.id} title={title} duration={formatDuration(part.durationMs)}
        disabled={busy || recording.state !== 'idle'} onPress={() => void run('Opening recording…', () => previewRecording(part.id, title))} />
    })}
    {!!parts.length && recording.state !== 'idle' && <Label variant="caption" tone="muted">Finish the active recording to play this audio.</Label>}
    {canProcess && (!notes || needsRetry) && <Card>
      <Action title={processTitle} icon={needsRetry ? 'refresh-outline' : 'sparkles-outline'} disabled={busy || editing} onPress={generate} />
      <Label variant="caption" tone="muted">
        {supportsMeetingFallback(connection.url) ? 'Uses OpenAI, with Cloudflare AI available as a backup.' : 'Uses the AI service connected in Settings.'}
      </Label>
      {needsRetry && <ErrorText message={error} />}
    </Card>}
    {(busy || message || (error && !needsRetry)) && <View accessibilityLiveRegion="polite">
      {busy ? <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
        <ActivityIndicator size="small" /><Label variant="caption" tone="muted">{progress}</Label>
      </View> : !!message && <Label variant="caption" tone="muted">{message}</Label>}
      {!needsRetry && <ErrorText message={error} />}
    </View>}
    <MeetingTabs value={tab} onChange={setTab} />
    {tab === 'Transcript' ? <Card>
      {transcriptDraft !== null ? <>
        <Field label="Transcript or meeting notes" value={transcriptDraft} onChange={setTranscriptDraft} multiline editable={!busy} />
        <Action title="Save transcript" icon="checkmark-outline" disabled={busy} onPress={() => void run('Saving…', async () => {
          await patch(id, { transcript: transcriptDraft.trim() })
          setTranscriptDraft(null)
          setMessage('Transcript saved.')
        })} />
        <MeetingAction title="Cancel" disabled={busy} onPress={() => setTranscriptDraft(null)} />
      </> : <>
        <Label tone={meeting.transcript ? 'text' : 'muted'}>{meeting.transcript || (parts.length ? 'A transcript will appear here after processing.' : 'Add notes or paste a transcript.')}</Label>
        {!meeting.transcript && transcribedParts > 0 && <Label tone="muted">Transcription saved for {transcribedParts} of {parts.length} parts.</Label>}
        <MeetingAction title={meeting.transcript ? 'Edit transcript' : 'Add transcript'} icon="create-outline" disabled={busy}
          onPress={() => setTranscriptDraft(meeting.transcript ?? '')} />
        {!!parts.length && (!!meeting.transcript || transcribedParts > 0) &&
          <MeetingAction title="Retranscribe audio" icon="refresh-outline" disabled={busy || editing} onPress={() => void run('Preparing audio…', async () => {
            await retranscribeMeeting(meeting, connection, patch, setProgress)
            setMessage(notes ? 'Transcript updated. Regenerate the summary to use it.' : 'Transcript updated.')
          })} />}
      </>}
    </Card> : <Card>
      {draft ? <>
        <Field label="Meeting summary" value={draft.summary} onChange={summary => setDraft({ ...draft, summary })} multiline editable={!busy} />
        <Field label="Decisions, one per line" value={draft.decisions} onChange={decisions => setDraft({ ...draft, decisions })} multiline editable={!busy} />
        <Field label="Action items, one per line" value={draft.actions} onChange={actions => setDraft({ ...draft, actions })} multiline editable={!busy} />
        <Action title="Save summary" icon="checkmark-outline" disabled={busy} onPress={() => void run('Saving…', async () => {
          await patch(id, { notes: { summary: draft.summary.trim(), decisions: noteLines(draft.decisions), actions: noteLines(draft.actions) }, status: 'processed' })
          setDraft(null)
          setMessage('Summary saved.')
        })} />
        <MeetingAction title="Cancel" disabled={busy} onPress={() => setDraft(null)} />
      </> : <>
        {notes ? <>
          <Label>{notes.summary}</Label>
          {!!notes.decisions.length && <>
            <Label variant="heading">Decisions</Label>
            {notes.decisions.map((decision, index) => <Label key={index}>• {decision}</Label>)}
          </>}
          {!!notes.actions.length && <>
            <Label variant="heading">Action items</Label>
            {notes.actions.map((action, index) => <Label key={index}>• {action}</Label>)}
          </>}
        </> : <Label tone="muted">Your summary, decisions, and action items will appear here.</Label>}
        <MeetingActions>
          <MeetingAction title={notes ? 'Edit summary' : 'Write summary offline'} icon="create-outline" disabled={busy} onPress={() => editNotes(notes ?? blankNotes)} />
          {notes && <>
            <MeetingAction title="Copy" icon="copy-outline" disabled={busy} onPress={() => void run('Copying…', async () => {
              if (!device) throw new Error('Clipboard unavailable.')
              await device.copyText(formatNotes(notes))
              setMessage('Copied on this iPhone.')
            })} />
            <MeetingAction title="Share" icon="share-outline" disabled={busy} onPress={() => void run('Sharing…', async () => {
              await Share.share({ message: formatNotes(notes), title: meeting.title })
            })} />
            <MeetingAction title="Email summary" icon="mail-outline" disabled={busy} onPress={() => void run('Opening Gmail…', async () => {
              const to = await getMeetingEmailRecipient(connection)
              const subject = 'Meeting summary — ' + meeting.title.trim().replace(/\s+/g, ' ')
              const query = new URLSearchParams({ to, subject, body: formatNotes(notes) }).toString().replace(/\+/g, '%20')
              try { await Linking.openURL('googlegmail:///co?' + query) }
              catch { throw new Error('Could not open Gmail. Install the Gmail app and sign in to your account, then try again.') }
            })} />
            {!!notes.actions.length && <MeetingAction title="Send actions to Secretary" icon="checkmark-outline" disabled={busy || !workspaceReady}
              onPress={() => void run('Saving actions…', async () => {
                if (!await change(data => addFollowUps(data, 'Meeting ' + id, notes.actions))) throw new Error('Could not save the actions.')
                setMessage('Actions saved in Secretary.')
              })} />}
            {canProcess && !needsRetry && <MeetingAction title="Regenerate summary" icon="sparkles-outline" disabled={busy || editing} onPress={generate} />}
          </>}
        </MeetingActions>
      </>}
    </Card>}
    <MeetingAction title="Delete meeting" destructive disabled={busy || editing} onPress={() => confirmDeletion(`Delete ${meeting.title}?`, async () => {
      await deleteMeetings([id])
      navigation.goBack()
    })} />
  </Screen>
}
