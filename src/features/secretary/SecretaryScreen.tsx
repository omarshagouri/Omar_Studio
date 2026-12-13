import { useState } from 'react'
import { Action, Card, Label, Screen } from '../../ui/components'
import { Field, ErrorText } from '../../ui/Fields'
import { isDueDate, makeId, reminderTime, type Task } from '../../workspace/model'
import { device } from '../../workspace/native'
import { useWorkspace } from '../../workspace/Workspace'
export function SecretaryScreen() {
  const { data, change, ready } = useWorkspace()
  const [title, setTitle] = useState('')
  const [due, setDue] = useState('')
  const [error, setError] = useState('')
  const [reminder, setReminder] = useState('')

  async function remind(task: Task) {
    setError('')
    setReminder('')
    const time = reminderTime(task.due)
    if (!time || !device) {
      setError('A future due date is needed for a 9 a.m. reminder.')
      return
    }
    try {
      if (await device.scheduleReminder(task.id, time)) setReminder('Reminder scheduled for 9 a.m. on ' + task.due + '.')
      else setError('Allow Omar Studio notifications in iPhone Settings to schedule reminders.')
    } catch {
      setError('Could not schedule the reminder.')
    }
  }

  async function complete(task: Task) {
    try {
      await device?.cancelReminder(task.id)
      await change(workspace => ({ ...workspace, tasks: workspace.tasks.map(item => item.id === task.id ? { ...item, done: true } : item) }))
    } catch {
      setError('Could not clear the task reminder.')
    }
  }
  const open = data.tasks.filter(t => !t.done).sort((a,b) => (a.due || '9999').localeCompare(b.due || '9999'))
  const done = data.tasks.filter(t => t.done)
  const today = new Date().toLocaleDateString('sv-SE')
  function add() {
    if (!ready || !title.trim() || !isDueDate(due.trim())) { setError('Enter a task and an optional valid YYYY-MM-DD date.'); return }
    change(d => ({ ...d, tasks: [{ id: makeId(), title: title.trim(), due: due.trim(), source: 'Manual', done: false }, ...d.tasks] }))
    setTitle(''); setDue(''); setError('')
  }
  return <Screen><Label variant="title">Personal Secretary</Label><Label tone="muted">A single action inbox across your workspace. No email or calendar is accessed yet.</Label>
    <Card><Field label="New task" value={title} onChange={setTitle} /><Field label="Due date (YYYY-MM-DD, optional)" value={due} onChange={setDue} /><Action title="Add task" icon="add-outline" onPress={add} /><ErrorText message={error} />{reminder ? <Label tone="muted">{reminder}</Label> : null}</Card>
    <Label variant="heading">Open · {open.length}</Label>
    {open.length === 0 && <Label tone="muted">No outstanding tasks.</Label>}
    {open.map(t => <Card key={t.id}><Label variant="heading">{t.title}</Label><Label tone={t.due && t.due < today ? 'danger' : 'muted'}>{t.due ? 'Due ' + t.due : 'No deadline'} · {t.source}</Label>{t.due && <Action title="Remind me at 9 a.m." icon="notifications-outline" onPress={() => void remind(t)} />}<Action title="Complete" icon="checkmark-outline" onPress={() => void complete(t)} /></Card>)}
    <Label variant="heading">Completed · {done.length}</Label>
    {done.map(t => <Card key={t.id}><Label>{t.title}</Label><Action title="Reopen" icon="refresh-outline" onPress={() => change(d => ({ ...d, tasks: d.tasks.map(x => x.id === t.id ? { ...x, done: false } : x) }))} /><Action title="Delete" icon="trash-outline" onPress={() => change(d => ({ ...d, tasks: d.tasks.filter(x => x.id !== t.id) }))} /></Card>)}
  </Screen>
}
