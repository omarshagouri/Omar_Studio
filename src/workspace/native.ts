import { requireOptionalNativeModule } from 'expo'
import type { Meeting } from '../features/meetings/model'

export type AudioStatus = { state: 'recording' | 'paused' | 'interrupted'; elapsedMs: number }

type StudioDevice = {
  permission(): Promise<boolean>
  start(title: string): Promise<void>
  pause(): Promise<void>
  resume(): Promise<void>
  stop(): Promise<Meeting>
  status(): Promise<AudioStatus>
  recoverRecordings(): Promise<Meeting[]>
  acknowledgeRecordings(ids: string[]): Promise<void>
  readConnection(): Promise<string | null>
  writeConnection(value: string | null): Promise<void>
  copyText(value: string): Promise<void>
  pickPhoto(source: 'camera' | 'library'): Promise<string | null>
  scheduleReminder(id: string, timestamp: number): Promise<boolean>
  cancelReminder(id: string): Promise<void>
}

export const device = requireOptionalNativeModule<StudioDevice>('StudioDevice')
