import type { CaptureKind } from '../workspace/model'

export type StudioRoutes = {
  Dashboard: undefined
  Settings: undefined
  Meetings: undefined
  MeetingDetails: { meetingId: string }
  Capture: { kind?: CaptureKind } | undefined
  Secretary: undefined
  Padel: undefined
  AmpCoreX: undefined
}
