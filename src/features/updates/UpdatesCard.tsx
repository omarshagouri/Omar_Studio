import * as Updates from 'expo-updates'
import { createContext, useContext, useEffect, useRef, useState, type PropsWithChildren } from 'react'
import { AppState } from 'react-native'
import appConfig from '../../../app.json'
import { Action, Card, Label } from '../../ui/components'

type CheckStatus = 'idle' | 'checking' | 'downloading' | 'current' | 'ready' | 'rollback' | 'failed'
const statuses: Record<CheckStatus, string> = {
  idle: 'Ready to check for updates',
  checking: 'Checking for updates…',
  downloading: 'Downloading signed update…',
  current: 'Up to date',
  ready: 'Downloaded. Installs the next time the app starts.',
  rollback: 'Rollback ready. The built-in version will load the next time the app starts.',
  failed: 'Could not check or download an update. Your current version is still available.',
}

const UpdateContext = createContext({ status: 'idle' as CheckStatus, check: () => {} })

function manifestAppVersion(manifest: typeof Updates.manifest | undefined) {
  const metadata = manifest && 'metadata' in manifest ? manifest.metadata : undefined
  if (metadata && 'appVersion' in metadata && typeof metadata.appVersion === 'string') return metadata.appVersion
}

export function UpdateProvider({ children }: PropsWithChildren) {
  const [status, setStatus] = useState<CheckStatus>('idle')
  const inProgress = useRef(false)

  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') void check()
    })
    void check()
    return () => subscription.remove()
  }, [])

  async function check() {
    if (!Updates.isEnabled || inProgress.current) return
    inProgress.current = true
    setStatus('checking')
    try {
      const result = await Updates.checkForUpdateAsync()
      if (!result.isAvailable && !result.isRollBackToEmbedded) {
        setStatus('current')
        return
      }
      setStatus('downloading')
      const downloaded = await Updates.fetchUpdateAsync()
      setStatus(downloaded.isRollBackToEmbedded ? 'rollback' : downloaded.isNew ? 'ready' : 'current')
    } catch {
      setStatus('failed')
    } finally {
      inProgress.current = false
    }
  }

  return <UpdateContext.Provider value={{ status, check }}>{children}</UpdateContext.Provider>
}

export function UpdatesCard() {
  const { status, check } = useContext(UpdateContext)
  const { isUpdatePending, downloadedUpdate } = Updates.useUpdates()
  const appVersion = manifestAppVersion(Updates.manifest) ?? appConfig.expo.version
  const versionDetail = Updates.isEmbeddedLaunch ? 'Built-in version' :
    Updates.createdAt && Updates.updateId
      ? `Installed update · ${Updates.createdAt.toLocaleDateString()} · ${Updates.updateId.slice(0, 8)}`
      : 'Development version'
  const message = isUpdatePending
    ? statuses[downloadedUpdate?.type === 'rollback' ? 'rollback' : 'ready']
    : statuses[status]
  const downloadedVersion = downloadedUpdate?.type === 'new' ? manifestAppVersion(downloadedUpdate.manifest) : undefined

  return (
    <Card>
      <Label variant="heading">App updates</Label>
      <Label>{`App version v${appVersion}`}</Label>
      <Label variant="caption" tone="muted">{versionDetail}</Label>
      {isUpdatePending && downloadedUpdate?.updateId &&
        <Label variant="caption" tone="muted">
          Downloaded update {downloadedVersion ? `v${downloadedVersion}` : downloadedUpdate.updateId.slice(0, 8)}
        </Label>}
      {Updates.runtimeVersion && <Label variant="caption" tone="muted">Runtime {Updates.runtimeVersion}</Label>}
      <Label tone="muted">{Updates.isEnabled ? message : 'Updates require a signed release build.'}</Label>
      {Updates.isEnabled && status !== 'checking' && status !== 'downloading' &&
        <Action title="Check for Updates" icon="refresh-outline" onPress={check} />}
    </Card>
  )
}
