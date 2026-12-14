import { type ComponentRef, useRef, useState } from 'react'
import { Alert, type ScrollView } from 'react-native'
import { Action, Card, Label, Screen } from '../../ui/components'
import { Choice, ErrorText, Field } from '../../ui/Fields'
import { addFollowUps, filterProduction, makeId, stages, type ProductionItem, type ProductionStage } from '../../workspace/model'
import { useWorkspace } from '../../workspace/Workspace'

export function LocalPlanner({ onBack }: { onBack: () => void }) {
  const { data, change, ready, error: storageError } = useWorkspace()
  const [title, setTitle] = useState('')
  const [format, setFormat] = useState<ProductionItem['format']>('LF')
  const [stage, setStage] = useState<ProductionStage>('Idea')
  const [next, setNext] = useState('')
  const [query, setQuery] = useState('')
  const [formatFilter, setFormatFilter] = useState<'all' | ProductionItem['format']>('all')
  const [editing, setEditing] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const locked = useRef(false)
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null)
  const visible = filterProduction(data.production, formatFilter, query)

  function reset() {
    setEditing(null)
    setTitle('')
    setStage('Idea')
    setNext('')
  }

  async function save() {
    if (!ready || locked.current) return
    if (!title.trim()) { setError('Enter a production item title.'); return }
    locked.current = true
    setBusy(true)
    setError('')
    setMessage('')
    const saved = await change(data => {
      const fields = { title: title.trim(), format, stage, next: next.trim() }
      return {
        ...data,
        production: editing
          ? data.production.map(item => item.id === editing ? { ...item, ...fields } : item)
          : [{ ...fields, id: makeId() }, ...data.production],
      }
    })
    if (saved) reset()
    locked.current = false
    setBusy(false)
  }

  function edit(item: ProductionItem) {
    setEditing(item.id)
    setTitle(item.title)
    setFormat(item.format)
    setStage(item.stage)
    setNext(item.next)
    setMessage('')
    scroll.current?.scrollTo({ y: 0 })
  }

  async function handOff(item: ProductionItem) {
    const saved = await change(data => addFollowUps(data, 'AmpCoreX ' + item.id, [item.next]))
    if (saved) setMessage('The next action is in Secretary.')
  }

  return <Screen scrollRef={scroll}>
    <Label variant="title">Local planning</Label>
    <Label tone="muted">Private local plans only. These do not update the live production pipelines.</Label>
    <Action title="Back to production dashboard" icon="arrow-back-outline" onPress={onBack} />
    <Card>
      <Label variant="heading">Local planning overview</Label>
      <Field label="Search title, stage or next action" value={query} onChange={setQuery} />
      <Choice label="Filter formats" choices={['all', 'LF', 'SF']} value={formatFilter} onChange={setFormatFilter} />
      <Label>{visible.filter(item => item.format === 'LF').length} long-form · {visible.filter(item => item.format === 'SF').length} short-form</Label>
      {stages.map(value => {
        const count = visible.filter(item => item.stage === value).length
        return count ? <Label key={value} tone="muted">{value} · {count}</Label> : null
      })}
    </Card>
    <Card>
      <Label variant="heading">{editing ? 'Edit production item' : 'Add production item'}</Label>
      <Field label="Title or video ID" value={title} onChange={setTitle} editable={!busy} />
      <Choice label="Format" choices={['LF', 'SF']} value={format} onChange={setFormat} />
      <Choice label="Stage" choices={stages} value={stage} onChange={setStage} />
      <Field label="Next action" value={next} onChange={setNext} editable={!busy} />
      <Action title={editing ? 'Save production changes' : 'Add item'} icon="checkmark-outline" disabled={busy || !ready} onPress={() => void save()} />
      {editing && <Action title="Cancel edit" icon="close-outline" disabled={busy} onPress={reset} />}
      <ErrorText message={error || storageError} />
      {message ? <Label tone="muted">{message}</Label> : null}
    </Card>
    {!visible.length && <Label tone="muted">{data.production.length ? 'No matching production items.' : 'No production items yet.'}</Label>}
    {visible.map(item => <Card key={item.id}>
      <Label variant="caption" tone="accent">{item.format} · {item.stage}</Label>
      <Label variant="heading">{item.title}</Label>
      {item.next ? <Label>{item.next}</Label> : null}
      <Action title="Edit production item" icon="create-outline" disabled={busy} onPress={() => edit(item)} />
      {item.next ? <Action title="Add action to Secretary" icon="checkmark-outline" disabled={busy} onPress={() => void handOff(item)} /> : null}
      <Action title="Remove local item" icon="trash-outline" disabled={busy} onPress={() => Alert.alert(
        'Remove this item?', 'The local production item will be removed.', [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Remove', style: 'destructive', onPress: () => void change(data => ({
            ...data, production: data.production.filter(entry => entry.id !== item.id),
          })) },
        ],
      )} />
    </Card>)}
  </Screen>
}
