import { useState } from 'react'
import { Action, Card, Label, Screen } from '../../ui/components'
import { ErrorText, Field } from '../../ui/Fields'
import { useStudioTheme } from '../../ui/theme'
import { defaultBackend, normalizeBackendUrl } from '../../workspace/api'
import { useMeetingSession } from '../meetings/session'
import { UpdatesCard } from '../updates/UpdatesCard'

export function SettingsScreen() {
  const { isDark } = useStudioTheme()
  const { connection, connect } = useMeetingSession()
  const [url, setUrl] = useState(connection.url)
  const [token, setToken] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  async function save(disconnect = false) {
    setError('')
    setMessage('')
    const endpoint = normalizeBackendUrl(url)
    const secret = token.trim() || (endpoint === connection.url ? connection.token : '')
    if (!disconnect && (!endpoint || !/^[!-~]{32,256}$/.test(secret))) {
      setError('Enter a valid HTTPS address and a backend token of 32 to 256 characters.')
      return
    }
    if (saving) return
    setSaving(true)
    try {
      await connect(disconnect ? null : { url: endpoint ?? defaultBackend, token: secret })
      setToken('')
      if (disconnect) setUrl(defaultBackend)
      setMessage(disconnect ? 'Backend disconnected.' : 'Connection saved in iPhone Keychain.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not save the connection.')
    } finally {
      setSaving(false)
    }
  }

  return <Screen>
    <Label variant="title">Settings</Label>
    <Card>
      <Label variant="heading">Appearance</Label>
      <Label tone="muted">Follows iPhone settings · {isDark ? 'Dark' : 'Light'}</Label>
    </Card>
    <Card>
      <Label variant="heading">Meeting backend</Label>
      <Label tone="muted">{connection.token ? 'Token saved in iPhone Keychain.' : 'Enter the access token for your private backend.'}</Label>
      <Field label="Backend HTTPS URL" value={url} onChange={setUrl} editable={!saving} />
      <Field label={connection.token ? 'Replace access token (optional)' : 'Access token'} value={token} onChange={setToken} secret editable={!saving} />
      <Action title="Save connection" icon="lock-closed-outline" onPress={() => void save()} disabled={saving} />
      {connection.token !== '' && <Action title="Disconnect" icon="close-outline" onPress={() => void save(true)} disabled={saving} />}
      <ErrorText message={error} />
      <Label tone="muted">{message}</Label>
    </Card>
    <UpdatesCard />
  </Screen>
}
