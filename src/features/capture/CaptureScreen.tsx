import { useRef, useState } from 'react'
import { Share } from 'react-native'
import type { NativeStackScreenProps } from '@react-navigation/native-stack'
import type { StudioRoutes } from '../../app/routes'
import { Action, Card, Label, Screen } from '../../ui/components'
import { Choice, ErrorText, Field } from '../../ui/Fields'
import { analyze, type Notes } from '../../workspace/api'
import { attachmentFile, importAttachment } from '../../workspace/attachments'
import { addFollowUps, classify, filterCaptures, makeId, type Attachment, type Capture, type CaptureKind } from '../../workspace/model'
import { useWorkspace } from '../../workspace/Workspace'
import { useMeetingSession } from '../meetings/session'

const kinds: CaptureKind[] = ['general', 'task', 'meeting', 'padel', 'ampcorex']

export function CaptureScreen({ route }: NativeStackScreenProps<StudioRoutes, 'Capture'>) {
  const { data, change, ready, error: storageError } = useWorkspace()
  const { connection } = useMeetingSession()
  const [text, setText] = useState('')
  const [kind, setKind] = useState<CaptureKind>(route.params?.kind ?? 'general')
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<'all' | CaptureKind>('all')
  const [notes, setNotes] = useState<Notes>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const locked = useRef(false)
  const visible = filterCaptures(data.captures, category, query)

  async function run(action: () => Promise<void>) {
    if (!ready || locked.current) return
    locked.current = true
    setBusy(true)
    setError('')
    try { await action() }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Capture failed.') }
    finally { locked.current = false; setBusy(false) }
  }

  async function save(attachment?: Attachment) {
    const content = text.trim() || attachment?.name
    if (!content) throw new Error('Enter a note or choose an attachment.')
    const entry = { id: makeId(), text: content, kind, at: Date.now(), attachment, notes }
    if (!await change(previous => ({ ...previous, captures: [entry, ...previous.captures] }))) throw new Error('Could not save this capture.')
    setText('')
    setNotes(undefined)
  }

  async function attach(source: 'files' | 'camera' | 'library') {
    const attachment = await importAttachment(source)
    if (attachment) await save(attachment)
  }

  async function share(capture: Capture) {
    const file = capture.attachment && attachmentFile(capture.attachment)
    if (file && !file.exists) throw new Error('The local attachment could not be opened.')
    await Share.share(file ? { url: file.uri, message: capture.text } : { message: capture.text })
  }

  async function preview(capture: Capture) {
    const file = capture.attachment && attachmentFile(capture.attachment)
    if (!file?.exists) throw new Error('The local attachment could not be opened.')
    await file.preview()
  }

  async function analyzeCapture(capture: Capture) {
    const result = await analyze(connection, capture.text, capture.kind === 'meeting' || capture.kind === 'task' ? capture.kind : 'general')
    const saved = await change(previous => ({ ...previous, captures: previous.captures.map(item =>
      item.id === capture.id ? { ...item, notes: result } : item,
    ) }))
    if (!saved) throw new Error('Could not save analysis.')
  }

  async function remove(capture: Capture) {
    const file = capture.attachment && attachmentFile(capture.attachment)
    if (!await change(previous => ({ ...previous, captures: previous.captures.filter(item => item.id !== capture.id) }))) {
      throw new Error('Could not remove this capture. The attachment was kept.')
    }
    if (file?.exists) file.delete()
  }

  return <Screen>
    <Label variant="title">Universal Capture</Label>
    <Card>
      <Field label="Text or link" value={text} onChange={value => { setText(value); setKind(route.params?.kind ?? classify(value)); setNotes(undefined) }} editable={!busy} multiline />
      <Choice label="Category" choices={kinds} value={kind} onChange={value => { if (!locked.current) { setKind(value); setNotes(undefined) } }} />
      <Action title="Save note" icon="archive-outline" disabled={!ready || busy} onPress={() => void run(() => save())} />
      <Action title="Import a file" icon="document-outline" disabled={!ready || busy} onPress={() => void run(() => attach('files'))} />
      <Action title="Choose a photo" icon="images-outline" disabled={!ready || busy} onPress={() => void run(() => attach('library'))} />
      <Action title="Take a photo" icon="camera-outline" disabled={!ready || busy} onPress={() => void run(() => attach('camera'))} />
      <Label variant="caption" tone="muted">Attachments stay on this iPhone unless you share or export them.</Label>
      <Action title={busy ? 'Working…' : 'Analyze text with AI'} icon="sparkles-outline" disabled={busy || !ready || !text.trim()}
        onPress={() => void run(async () => { setNotes(await analyze(connection, text.trim(), kind === 'meeting' || kind === 'task' ? kind : 'general')) })} />
      {notes && <>
        <Label>{notes.summary}</Label>
        <Action title="Send actions to Secretary" icon="checkmark-outline" onPress={() => void run(async () => {
          await change(previous => addFollowUps(previous, 'Capture analysis', notes.actions))
          setNotes(undefined)
        })} />
      </>}
      <ErrorText message={error || storageError} />
    </Card>
    <Label variant="heading">Inbox</Label>
    <Field label="Search captures" value={query} onChange={setQuery} />
    <Choice label="Filter categories" choices={['all', ...kinds]} value={category} onChange={setCategory} />
    {!visible.length && <Label tone="muted">{data.captures.length ? 'No matching captures.' : 'No saved captures.'}</Label>}
    {visible.map(capture => <Card key={capture.id}>
      <Label variant="caption" tone="accent">{capture.kind} · {new Date(capture.at).toLocaleDateString()}</Label>
      <Label>{capture.text}</Label>
      {capture.attachment && <>
        <Label tone="muted">{capture.attachment.name}</Label>
        <Action title="Preview attachment" icon="eye-outline" disabled={busy} onPress={() => void run(() => preview(capture))} />
      </>}
      {capture.notes ? <>
        <Label variant="heading">Saved analysis</Label>
        <Label>{capture.notes.summary}</Label>
        {!!capture.notes.actions.length && <Action title="Send saved actions to Secretary" icon="checkmark-outline" disabled={busy}
          onPress={() => void run(async () => {
            if (!await change(previous => addFollowUps(previous, 'Capture ' + capture.id, capture.notes?.actions ?? []))) throw new Error('Could not save the actions.')
          })} />}
      </> : !!connection.token && <Action title="Analyze saved text" icon="sparkles-outline" disabled={busy || !capture.text.trim()}
        onPress={() => void run(() => analyzeCapture(capture))} />}
      <Action title="Share" icon="share-outline" disabled={busy} onPress={() => void run(() => share(capture))} />
      <Action title="Create follow-up task" icon="add-outline" disabled={busy}
        onPress={() => void run(async () => {
          if (!await change(previous => addFollowUps(previous, 'Capture ' + capture.id, [capture.text.slice(0, 240)]))) throw new Error('Could not save the task.')
        })} />
      <Action title="Delete capture" icon="trash-outline" disabled={busy} onPress={() => void run(() => remove(capture))} />
    </Card>)}
  </Screen>
}
