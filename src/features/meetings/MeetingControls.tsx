import type { ComponentProps, PropsWithChildren } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { Glyph, Label } from '../../ui/components'
import { radius, spacing, useStudioTheme } from '../../ui/theme'

type Icon = ComponentProps<typeof Glyph>['name']

export function MeetingAction({ title, icon, onPress, disabled = false, destructive = false, iconOnly = false }: {
  title: string; icon?: Icon; onPress: () => void; disabled?: boolean; destructive?: boolean; iconOnly?: boolean
}) {
  const { colors } = useStudioTheme()
  const tone = destructive ? colors.danger : colors.accent
  return <Pressable accessibilityRole="button" accessibilityLabel={iconOnly ? title : undefined}
    accessibilityState={{ disabled }} disabled={disabled} onPress={onPress}
    style={({ pressed }) => [styles.action, iconOnly && styles.iconAction,
      { backgroundColor: pressed ? colors.tint : 'transparent', opacity: disabled ? 0.5 : 1 }]}>
    {icon && !destructive && <Glyph name={icon} size={18} />}
    {!iconOnly && <Text style={[styles.actionText, { color: tone }]}>{title}</Text>}
  </Pressable>
}

export function MeetingActions({ children }: PropsWithChildren) {
  return <View style={styles.actions}>{children}</View>
}

export type MeetingTab = 'Summary' | 'Transcript'

export function MeetingTabs({ value, onChange }: { value: MeetingTab; onChange: (tab: MeetingTab) => void }) {
  const { colors } = useStudioTheme()
  const tabs: MeetingTab[] = ['Summary', 'Transcript']
  return <View style={[styles.tabs, { backgroundColor: colors.surface, borderColor: colors.border }]}>
    {tabs.map(tab => <Pressable key={tab} accessibilityRole="tab" accessibilityState={{ selected: tab === value }}
      onPress={() => onChange(tab)} style={[styles.tab, tab === value && { backgroundColor: colors.tint }]}>
      <Text style={[styles.tabText, { color: tab === value ? colors.text : colors.muted }]}>{tab}</Text>
    </Pressable>)}
  </View>
}

export function RecordingRow({ title, duration, disabled, onPress }: {
  title: string; duration: string; disabled: boolean; onPress: () => void
}) {
  const { colors } = useStudioTheme()
  return <Pressable accessibilityRole="button" accessibilityLabel={`Play ${title.toLowerCase()}, ${duration}`}
    accessibilityState={{ disabled }} disabled={disabled} onPress={onPress}
    style={({ pressed }) => [styles.recording, { backgroundColor: colors.surface, borderColor: colors.border, opacity: disabled ? 0.5 : pressed ? 0.8 : 1 }]}>
    <View style={[styles.play, { backgroundColor: colors.tint }]}><Glyph name="play" size={20} /></View>
    <View style={styles.recordingLabels}>
      <Label variant="heading">{title}</Label>
      <Label variant="caption" tone="muted">{duration}</Label>
    </View>
    <Glyph name="chevron-forward" size={18} />
  </Pressable>
}

const styles = StyleSheet.create({
  action: { minHeight: 44, paddingHorizontal: spacing.sm, paddingVertical: spacing.xs, flexDirection: 'row',
    alignItems: 'center', gap: spacing.xs, borderRadius: radius.control, alignSelf: 'flex-start' },
  iconAction: { minWidth: 44, alignSelf: 'center', justifyContent: 'center' },
  actionText: { fontSize: 15, fontWeight: '600', flexShrink: 1 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: spacing.xs },
  tabs: { flexDirection: 'row', gap: 4, padding: 4, borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.control },
  tab: { flex: 1, minHeight: 44, padding: spacing.xs, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  tabText: { fontSize: 15, fontWeight: '600', textAlign: 'center' },
  recording: { flexDirection: 'row', alignItems: 'center', padding: spacing.sm, gap: spacing.sm,
    borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.control, minHeight: 68 },
  play: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  recordingLabels: { flex: 1, gap: 3 },
})
