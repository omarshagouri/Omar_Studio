import { Card, Label, Screen } from '../../ui/components'
import { UpdatesCard } from '../updates/UpdatesCard'
import { useStudioTheme } from '../../ui/theme'

export function SettingsScreen() {
  const { isDark } = useStudioTheme()
  return (
    <Screen>
      <Label variant="title">Settings</Label>
      <Label variant="caption" tone="muted">OTA Test 001</Label>
      <Card>
        <Label variant="heading">Appearance</Label>
        <Label tone="muted">Follows iPhone settings · {isDark ? 'Dark' : 'Light'}</Label>
      </Card>
      <Card>
        <Label variant="heading">Meeting data</Label>
        <Label tone="muted">Completed demo meetings are saved on this iPhone.</Label>
      </Card>
      <UpdatesCard />
    </Screen>
  )
}
