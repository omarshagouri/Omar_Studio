import { type ComponentRef, useEffect, useRef, useState } from 'react'
import type { ScrollView } from 'react-native'
import { Action, Card, Label, Screen } from '../../ui/components'
import { Field, ErrorText } from '../../ui/Fields'
import { isDueDate, makeId, reminderTime, type Task } from '../../workspace/model'
import { device } from '../../workspace/native'
import { useWorkspace } from '../../workspace/Workspace'
import { LiveSecretaryPanel } from './LiveSecretaryPanel'

export function SecretaryScreen() {
  const { data, change, ready, error: storageError } = useWorkspace()
  const [title, setTitle] = useState('')
  const [due, setDue] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(timer)
  }, [])
  const [editing, setEditing] = useState<string | null>(null)
  const locked = useRef(false)
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null)
  const open = data.tasks.filter(task => !task.done).sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999'))
  const done = data.tasks.filter(task => task.done)
  const today = new Date(now).toLocaleDateString('sv-SE')

  async function run(operation: () => Promise<void>) {
    if (!ready || locked.current) return
    locked.current = true
    setBusy(true)
    setError('')
    setMessage('')
    try { await operation() }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not update the task.') }
    finally { locked.current = false; setBusy(false) }
  }

  async function update(id: string, fields: Partial<Task>) {
    const saved = await change(workspace => ({
      ...workspace, tasks: workspace.tasks.map(task => task.id === id ? { ...task, ...fields } : task),
    }))
    if (!saved) throw new Error('Could not save the task to local storage.')
  }

  function reset() {
    setTitle('')
    setDue('')
    setEditing(null)
  }

  async function save() {
    const cleanTitle = title.trim()
    const cleanDue = due.trim()
    if (!cleanTitle || !isDueDate(cleanDue)) throw new Error('Enter a task and an optional valid YYYY-MM-DD date.')
    const task = data.tasks.find(item => item.id === editing)
    if (task) {
      const dueChanged = task.due !== cleanDue
      if (dueChanged) await device?.cancelReminder(task.id)
      await update(task.id, { title: cleanTitle, due: cleanDue, reminderAt: dueChanged ? undefined : task.reminderAt })
      if (dueChanged && task.reminderAt) setMessage('Due date updated. You can schedule a new reminder.')
    } else {
      const entry = { id: makeId(), title: cleanTitle, due: cleanDue, source: 'Manual', done: false }
      if (!await change(data => ({ ...data, tasks: [entry, ...data.tasks] }))) throw new Error('Could not save the task.')
    }
    reset()
  }

  async function remind(task: Task) {
    const time = reminderTime(task.due)
    if (!time || !device) throw new Error('A future due date is needed for a 9 a.m. reminder.')
    if (!await device.scheduleReminder(task.id, time)) throw new Error('Allow Omar Studio notifications in iPhone Settings.')
    await update(task.id, { reminderAt: time })
    setMessage('Reminder scheduled for ' + new Date(time).toLocaleString() + '.')
  }

  async function cancelReminder(task: Task, complete = false) {
    await device?.cancelReminder(task.id)
    await update(task.id, { reminderAt: undefined, done: complete })
    setMessage(complete ? 'Task completed.' : 'Reminder canceled.')
  }

  return <Screen scrollRef={scroll}>
    <Label variant="title">Personal Secretary</Label>
    <LiveSecretaryPanel />
    <Label variant="heading">Local tasks</Label>
    <Card>
      <Label variant="heading">{editing ? 'Edit task' : 'New task'}</Label>
      <Field label="Task title" value={title} onChange={setTitle} editable={!busy} />
      <Field label="Due date (YYYY-MM-DD, optional)" value={due} onChange={setDue} editable={!busy} />
      <Action title={editing ? 'Save task changes' : 'Add task'} icon="checkmark-outline" disabled={!ready || busy} onPress={() => void run(save)} />
      {editing && <Action title="Cancel edit" icon="close-outline" disabled={busy} onPress={reset} />}
      <ErrorText message={error || storageError} />
      {message ? <Label tone="muted">{message}</Label> : null}
    </Card>
    <Label variant="heading">Open · {open.length}</Label>
    {!open.length && <Label tone="muted">No outstanding tasks.</Label>}
    {open.map(task => <Card key={task.id}>
      <Label variant="heading">{task.title}</Label>
      <Label tone={task.due && task.due < today ? 'danger' : 'muted'}>{task.due ? 'Due ' + task.due : 'No deadline'} · {task.source}</Label>
      {task.reminderAt && task.reminderAt > now ? <>
        <Label tone="muted">Reminder · {new Date(task.reminderAt).toLocaleString()}</Label>
        <Action title="Cancel reminder" icon="notifications-off-outline" disabled={busy} onPress={() => void run(() => cancelReminder(task))} />
      </> : !!reminderTime(task.due, now) && <>
        <Action title="Remind me at 9 a.m." icon="notifications-outline" disabled={busy} onPress={() => void run(() => remind(task))} />
        <Action title="Clear any reminder" icon="notifications-off-outline" disabled={busy} onPress={() => void run(() => cancelReminder(task))} />
      </>}
      <Action title="Edit task" icon="create-outline" disabled={busy} onPress={() => {
        setEditing(task.id); setTitle(task.title); setDue(task.due)
        scroll.current?.scrollTo({ y: 0 })
      }} />
      <Action title="Complete" icon="checkmark-outline" disabled={busy} onPress={() => void run(() => cancelReminder(task, true))} />
    </Card>)}
    <Label variant="heading">Completed · {done.length}</Label>
    {done.map(task => <Card key={task.id}>
      <Label>{task.title}</Label>
      <Action title="Reopen" icon="refresh-outline" disabled={busy} onPress={() => void run(() => update(task.id, { done: false }))} />
      <Action title="Delete" icon="trash-outline" disabled={busy} onPress={() => void run(async () => {
        if (!await change(data => ({ ...data, tasks: data.tasks.filter(item => item.id !== task.id) }))) throw new Error('Could not remove the task.')
      })} />
    </Card>)}
  </Screen>
}
