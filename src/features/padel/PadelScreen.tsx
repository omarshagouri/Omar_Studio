import type { NativeStackScreenProps } from '@react-navigation/native-stack'
import type { StudioRoutes } from '../../app/routes'
import { type ComponentRef, useRef, useState } from 'react'
import { Alert, type ScrollView } from 'react-native'
import { Action, Card, Label, Screen } from '../../ui/components'
import { Choice, ErrorText, Field } from '../../ui/Fields'
import { filterMatches, makeId, matchStats, partnerStats, validScore, type Match } from '../../workspace/model'
import { useWorkspace } from '../../workspace/Workspace'

export function PadelScreen({ navigation }: NativeStackScreenProps<StudioRoutes, 'Padel'>) {
  const { data, ready, change, error: storageError } = useWorkspace()
  const [partner, setPartner] = useState('')
  const [opponents, setOpponents] = useState('')
  const [side, setSide] = useState<Match['side']>('left')
  const [us, setUs] = useState('')
  const [them, setThem] = useState('')
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [sideFilter, setSideFilter] = useState<'all' | Match['side']>('all')
  const [editing, setEditing] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const locked = useRef(false)
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null)
  const visible = filterMatches(data.matches, sideFilter, query)
  const stats = matchStats(visible)

  function reset() {
    setEditing(null)
    setUs('')
    setThem('')
  }

  async function save() {
    if (!ready || locked.current) return
    if (!partner.trim() || !opponents.trim() || !validScore(us) || !validScore(them)) {
      setError('Enter partner, opponents and non-negative whole-number scores.')
      return
    }
    locked.current = true
    setBusy(true)
    setError('')
    const saved = await change(data => {
      const fields = { partner: partner.trim(), opponents: opponents.trim(), side, us: Number(us), them: Number(them) }
      return {
        ...data,
        matches: editing
          ? data.matches.map(match => match.id === editing ? { ...match, ...fields } : match)
          : [{ ...fields, id: makeId(), at: Date.now() }, ...data.matches],
      }
    })
    if (saved) reset()
    locked.current = false
    setBusy(false)
  }

  function edit(match: Match) {
    setEditing(match.id)
    setPartner(match.partner)
    setOpponents(match.opponents)
    setSide(match.side)
    setUs(String(match.us))
    setThem(String(match.them))
    setError('')
    scroll.current?.scrollTo({ y: 0 })
  }

  return <Screen scrollRef={scroll}>
    <Label variant="title">Padel Intelligence</Label>
    <Card>
      <Label variant="heading">Performance</Label>
      <Field label="Search players" value={query} onChange={setQuery} />
      <Choice label="Filter stats by side" choices={['all', 'left', 'right']} value={sideFilter} onChange={setSideFilter} />
      <Label variant="timer">{stats.winRate === null ? '—' : stats.winRate + '%'}</Label>
      <Label tone="muted">Observed win rate · {stats.total} matches</Label>
      <Label>{stats.wins} W / {stats.draws} D / {stats.losses} L · {stats.points >= 0 ? '+' : ''}{stats.points} points</Label>
      <Label variant="caption" tone="muted">Local points · win +25, loss −15, draw +5.</Label>
    </Card>
    <Card>
      <Label variant="heading">{editing ? 'Edit match result' : 'Log result'}</Label>
      <Field label="Partner" value={partner} onChange={setPartner} editable={!busy} />
      <Field label="Opponents" value={opponents} onChange={setOpponents} editable={!busy} />
      <Choice label="Playing side" choices={['left', 'right']} value={side} onChange={setSide} />
      <Field label="Our score" numeric value={us} onChange={setUs} editable={!busy} />
      <Field label="Their score" numeric value={them} onChange={setThem} editable={!busy} />
      <Action title={editing ? 'Save score correction' : 'Save match'} icon="checkmark-outline" disabled={busy || !ready} onPress={() => void save()} />
      {editing && <Action title="Cancel edit" icon="close-outline" disabled={busy} onPress={reset} />}
      <ErrorText message={error || storageError} />
    </Card>
    <Label variant="heading">Partner breakdown</Label>
    {partnerStats(visible).map(item => <Card key={item.partner}>
      <Label variant="heading">{item.partner}</Label>
      <Label>{item.wins}/{item.total} wins · {item.winRate}%</Label>
      <Label tone="muted">Left · {item.left.wins}/{item.left.total} · Right · {item.right.wins}/{item.right.total}</Label>
    </Card>)}
    <Label variant="heading">Match history</Label>
    {!visible.length && <Label tone="muted">{data.matches.length ? 'No matching results.' : 'No results yet.'}</Label>}
    {visible.map(match => <Card key={match.id}>
      <Label variant="heading">{match.us}–{match.them} · {match.partner}</Label>
      <Label tone="muted">{match.opponents} · {match.side} · {new Date(match.at).toLocaleDateString()}</Label>
      <Action title="Edit result" icon="create-outline" disabled={busy} onPress={() => edit(match)} />
      <Action title="Remove result" icon="trash-outline" disabled={busy} onPress={() => Alert.alert(
        'Remove this match?', 'The result will be removed from local statistics.', [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Remove', style: 'destructive', onPress: () => void change(data => ({
            ...data, matches: data.matches.filter(item => item.id !== match.id),
          })) },
        ],
      )} />
    </Card>)}
    <Action title="Import a match screenshot" icon="images-outline" onPress={() => navigation.navigate('Capture', { kind: 'padel' })} />
  </Screen>
}
