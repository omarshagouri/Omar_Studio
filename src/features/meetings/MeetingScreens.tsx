import { useRef, useState } from 'react'
import { Share } from 'react-native'
import type { NativeStackScreenProps } from '@react-navigation/native-stack'
import type { StudioRoutes } from '../../app/routes'
import { Action, Card, Label, NavigationRow, Screen } from '../../ui/components'
import { ErrorText, Field } from '../../ui/Fields'
import { analyze, transcribe } from '../../workspace/api'
import { addFollowUps } from '../../workspace/model'
import { useWorkspace } from '../../workspace/Workspace'
import { device } from '../../workspace/native'
import { formatDuration, formatMeetingDate, formatNotes, searchMeetings, type Meeting } from './model'
import { useMeetingSession } from './session'

export function MeetingsScreen({ navigation }: NativeStackScreenProps<StudioRoutes, 'Meetings'>) {
  const { history, recording, start, pause, resume, stop, busy, ready, error } = useMeetingSession()
  const [title, setTitle] = useState('')
  const [consent, setConsent] = useState(false)
  const [query, setQuery] = useState('')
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

export function MeetingDetailsScreen({ route }: NativeStackScreenProps<StudioRoutes, 'MeetingDetails'>) {
  const { history, patch, connection } = useMeetingSession()
  const { change, ready: workspaceReady } = useWorkspace()
  const meeting = history.find(item => item.id === route.params.meetingId)
  const [progress, setProgress] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [draft, setDraft] = useState<string | null>(null)
  const busy = useRef(false)
  if (!meeting) return <Screen><Label>Meeting unavailable.</Label></Screen>

  async function process(item: Meeting) {
    if (processing.has(item.id) || busy.current) return
    processing.add(item.id)
    setMessage('')
    setError('')
    try {
      let transcript = item.transcript
      if (!transcript) {
        if (!item.audioUri) throw new Error('There is no audio to process.')
        setProgress('Transcribing audio…')
        transcript = await transcribe(connection, item.audioUri)
        await patch(item.id, { transcript })
      }
      setProgress('Generating summary and action items…')
      const notes = await analyze(connection, transcript, 'meeting')
      await patch(item.id, { notes, status: 'processed' })
      setMessage('Summary saved.')
    } catch (reason) {
      const detail = reason instanceof Error ? reason.message : 'Processing failed.'
      setError(item.audioUri ? detail + ' Your recording is still on this iPhone.' : detail)
    } finally {
      processing.delete(item.id)
      setProgress('')
    }
  }

  async function saveSummary(item: Meeting) {
    if (busy.current || draft === null || !item.notes) return
    busy.current = true
    setError('')
    try {
      await patch(item.id, { notes: { ...item.notes, summary: draft.trim() } })
      setDraft(null)
      setMessage('Summary saved.')
    } catch {
      setError('Could not save the edit to local storage. Try again before closing.')
    } finally {
      busy.current = false
    }
  }

  async function shareSummary(item: Meeting, copy: boolean) {
    if (!item.notes) return
    setError('')
    const text = formatNotes(item.notes)
    try {
      if (copy) {
        if (!device) throw new Error('Clipboard unavailable.')
        await device.copyText(text)
        setMessage('Copied on this iPhone.')
      } else {
        await Share.share({ message: text, title: item.title })
      }
    } catch {
      setError(copy ? 'Could not copy the summary.' : 'Could not share the summary.')
    }
  }

  return <Screen>
    <Label variant="title">{meeting.title}</Label>
    <Label tone="muted">{formatMeetingDate(meeting.startedAt)} · {formatDuration(meeting.durationMs)}</Label>
    <Card>
      <Label variant="heading">Transcript</Label>
      <Label>{meeting.transcript || (meeting.audioUri ? 'Recording saved on this iPhone.' : 'This earlier meeting has no recording.')}</Label>
      {(meeting.audioUri || meeting.transcript) && !meeting.notes && <>
        <Label variant="caption" tone="muted">Processing sends {meeting.transcript ? 'the transcript' : 'audio and transcript'} to your private backend and OpenAI.</Label>
        <Action title={meeting.transcript ? 'Generate summary' : 'Transcribe and summarize'} icon="sparkles-outline"
          disabled={!!progress} onPress={() => void process(meeting)} />
      </>}
    </Card>
    {meeting.notes && <Card>
      <Label variant="heading">Summary</Label>
      {draft === null ? <Label>{meeting.notes.summary}</Label> : <Field label="Edit summary" value={draft} onChange={setDraft} multiline />}
      <Label variant="heading">Decisions</Label>
      {meeting.notes.decisions.length ? meeting.notes.decisions.map((item, index) => <Label key={index}>{item}</Label>) : <Label tone="muted">None identified.</Label>}
      <Label variant="heading">Action items</Label>
      {meeting.notes.actions.length ? meeting.notes.actions.map((item, index) => <Label key={index}>{item}</Label>) : <Label tone="muted">None identified.</Label>}
      {draft === null ? <>
        <Action title="Edit summary" icon="create-outline" onPress={() => setDraft(meeting.notes?.summary ?? '')} />
        <Action title="Copy notes" icon="copy-outline" onPress={() => void shareSummary(meeting, true)} />
        <Action title="Share notes" icon="share-outline" onPress={() => void shareSummary(meeting, false)} />
        {!!meeting.notes.actions.length && <Action title="Send actions to Secretary" icon="checkmark-outline" disabled={!workspaceReady}
          onPress={() => void change(data => addFollowUps(data, 'Meeting ' + meeting.id, meeting.notes?.actions ?? []))} />}
      </> : <>
        <Action title="Save summary" icon="checkmark-outline" onPress={() => void saveSummary(meeting)} />
        <Action title="Cancel edit" icon="close-outline" onPress={() => setDraft(null)} />
      </>}
    </Card>}
    <ErrorText message={error} />
    <Label tone="muted">{progress || message}</Label>
  </Screen>
}
