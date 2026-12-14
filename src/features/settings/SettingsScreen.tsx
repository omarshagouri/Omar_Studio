import { useRef, useState } from 'react'
import { Alert } from 'react-native'
import { Action, Card, Label, Screen } from '../../ui/components'
import { ErrorText, Field } from '../../ui/Fields'
import { useStudioTheme } from '../../ui/theme'
import { normalizeBackendUrl, type Connection } from '../../workspace/api'
import { useMeetingSession } from '../meetings/session'
import { UpdatesCard } from '../updates/UpdatesCard'
import { MeetingPromptsCard } from './MeetingPromptsCard'

function ConnectionForm({ connection, close }: { connection: Connection; close: () => void }) {
  const { connect } = useMeetingSession()
  const [url, setUrl] = useState(connection.url)
  const [token, setToken] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const locked = useRef(false)

  async function save(value: Connection | null) {
    if (locked.current) return
    locked.current = true
    setError('')
    setSaving(true)
    try {
      await connect(value)
      setToken('')
      close()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not save the connection.')
    } finally {
      locked.current = false
      setSaving(false)
    }
  }

  function submit() {
    const endpoint = normalizeBackendUrl(url)
    const secret = token.trim() || (endpoint === connection.url ? connection.token : '')
    if (!endpoint || !/^[!-~]{32,256}$/.test(secret)) {
      setError('Enter a valid HTTPS address and a backend token of 32 to 256 characters.')
      return
    }
    void save({ url: endpoint, token: secret })
  }

  return <>
    <Field label="Backend HTTPS URL" value={url} onChange={setUrl} editable={!saving} />
    <Field label={connection.token ? 'New token (optional)' : 'Access token'} value={token} onChange={setToken} secret editable={!saving} />
    <Action title="Save connection" icon="lock-closed-outline" onPress={submit} disabled={saving} />
    <Action title="Cancel" icon="close-outline" onPress={close} disabled={saving} />
    {connection.token !== '' && <Action title="Disconnect" icon="unlink-outline" disabled={saving}
      onPress={() => Alert.alert('Disconnect the meeting backend?', 'The saved connection will be removed from Keychain.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Disconnect', style: 'destructive', onPress: () => void save(null) },
      ])} />}
    <ErrorText message={error} />
  </>
}

export function SettingsScreen() {
  const { isDark } = useStudioTheme()
  const { connection, connectionStatus, retryConnection } = useMeetingSession()
  const [managing, setManaging] = useState(false)

  return <Screen>
    <Label variant="title">Settings</Label>
    <Card>
      <Label variant="heading">Appearance</Label>
      <Label tone="muted">Follows iPhone settings · {isDark ? 'Dark' : 'Light'}</Label>
    </Card>
    <Card>
      <Label variant="heading">Meeting backend</Label>
      {connectionStatus === 'loading' && <Label tone="muted">Restoring saved connection…</Label>}
      {connectionStatus === 'unavailable' && <>
        <Label tone="muted">Could not read Keychain. Unlock your iPhone and try again.</Label>
        <Action title="Retry saved connection" icon="refresh-outline" onPress={retryConnection} />
      </>}
      {!managing && connectionStatus === 'saved' && <>
        <Label tone="muted">Connection saved on this iPhone. Omar Studio reuses it automatically.</Label>
        <Action title="Manage connection" icon="settings-outline" onPress={() => setManaging(true)} />
      </>}
      {!managing && connectionStatus === 'missing' && <>
        <Label tone="muted">Set up the private backend once on this iPhone.</Label>
        <Action title="Set up backend" icon="link-outline" onPress={() => setManaging(true)} />
      </>}
      {managing && (connectionStatus === 'saved' || connectionStatus === 'missing') &&
        <ConnectionForm connection={connection} close={() => setManaging(false)} />}
    </Card>
    <MeetingPromptsCard />
    <UpdatesCard />
  </Screen>
}
