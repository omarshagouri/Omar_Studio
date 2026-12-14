import type { NativeStackScreenProps } from '@react-navigation/native-stack'
import type { StudioRoutes } from '../../app/routes'
import { Label, NavigationRow, Screen } from '../../ui/components'

export function DashboardScreen({ navigation }: NativeStackScreenProps<StudioRoutes, 'Dashboard'>) {
  return (
    <Screen topInset>
      <Label variant="title">Omar Studio</Label>
      <Label variant="heading">Tools</Label>
      <NavigationRow
        title="AI Meeting Assistant"
        subtitle="Manage meeting sessions and review their status"
        icon="mic-outline"
        onPress={() => navigation.navigate('Meetings')}
      />
      <NavigationRow title="Universal Capture" subtitle="Save text, photos and files" icon="scan-outline" onPress={() => navigation.navigate('Capture')} />
      <NavigationRow title="Personal Secretary" subtitle="Tasks, deadlines and reminders" icon="calendar-outline" onPress={() => navigation.navigate('Secretary')} />
      <NavigationRow title="Padel Intelligence" subtitle="Match results and partner trends" icon="trophy-outline" onPress={() => navigation.navigate('Padel')} />
      <NavigationRow title="AmpCoreX Control Center" subtitle="Live short-form and long-form production" icon="videocam-outline" onPress={() => navigation.navigate('AmpCoreX')} />
      <NavigationRow
        title="Settings"
        subtitle="Appearance and app information"
        icon="settings-outline"
        onPress={() => navigation.navigate('Settings')}
      />
    </Screen>
  )
}
