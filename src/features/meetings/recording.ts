import { requireOptionalNativeModule } from 'expo'
import { Paths } from 'expo-file-system'
import { useCallback, useEffect, useRef, useState } from 'react'
import { AppState } from 'react-native'
import { makeId } from '../../workspace/model'
import { device } from '../../workspace/native'
import { meetingLimitMs, recordingBoundary, segmentTitle, type Meeting, type MeetingIdentity } from './model'

type ActiveMeeting = MeetingIdentity & { completedMs: number; segmentMs: number; segmentOpen: boolean; recoveryNeeded: boolean }
type Recording = { state: 'idle'; elapsedMs: 0 } | {
  state: 'recording' | 'paused' | 'interrupted'; elapsedMs: number; meetingId: string
}
const idle = { state: 'idle', elapsedMs: 0 } as const
const keepAwake = requireOptionalNativeModule<{
  activate(tag: string): Promise<boolean>; deactivate(tag: string): Promise<boolean>
}>('ExpoKeepAwake')
const awakeTag = 'omar-studio.meeting-recording'

export function useMeetingRecorder(ready: boolean, saveClip: (clip: Meeting) => Promise<void>) {
  const active = useRef<ActiveMeeting | null>(null)
  const locked = useRef(false)
  const [recording, setRecording] = useState<Recording>(idle)
  const [busy, setBusy] = useState(false)
  const [recordingError, setRecordingError] = useState('')
  const [recordingNotice, setRecordingNotice] = useState('')

  const show = useCallback((meeting: ActiveMeeting, state: 'recording' | 'paused' | 'interrupted') => {
    const elapsedMs = meeting.completedMs + meeting.segmentMs
    setRecording(current => current.state === state && current.elapsedMs === elapsedMs && current.meetingId === meeting.id
      ? current : { state, elapsedMs, meetingId: meeting.id })
  }, [])

  const beginSegment = useCallback(async (meeting: ActiveMeeting) => {
    if (!device) throw new Error('Recording is unavailable in this app runtime.')
    const available = Paths.availableDiskSpace
    if (available > 0 && available < 8 * 1024 * 1024) throw new Error('Free some iPhone storage to continue recording.')
    await device.start(segmentTitle(meeting))
    meeting.segmentMs = 0
    meeting.segmentOpen = true
    show(meeting, 'recording')
  }, [show])

  const finishSegment = useCallback(async (meeting: ActiveMeeting) => {
    if (!meeting.segmentOpen || !device) return
    meeting.segmentOpen = false
    meeting.segmentMs = 0
    const clip = await device.stop()
    meeting.completedMs += clip.durationMs
    return clip
  }, [])

  const persistSegment = useCallback(async (meeting: ActiveMeeting, clip: Meeting | undefined) => {
    if (!clip) return
    try {
      await saveClip(clip)
      meeting.recoveryNeeded = false
    } catch {
      meeting.recoveryNeeded = true
      throw new Error('This part is saved on your iPhone. Reopen Omar Studio to recover it in history.')
    }
  }, [saveClip])

  const perform = useCallback(async (operation: () => Promise<void>, showBusy = true) => {
    if (locked.current) return
    locked.current = true
    if (showBusy) {
      setBusy(true)
      setRecordingError('')
      setRecordingNotice('')
    }
    try { await operation() }
    catch (reason) { setRecordingError(reason instanceof Error ? reason.message : 'Recording operation failed.') }
    finally {
      locked.current = false
      if (showBusy) setBusy(false)
    }
  }, [])

  const sessionOpen = recording.state !== 'idle'
  useEffect(() => {
    if (!sessionOpen || !device) return
    const recorder = device
    const refresh = () => void perform(async () => {
      const meeting = active.current
      if (!meeting?.segmentOpen) return
      const status = await recorder.status()
      if (status.state !== 'interrupted') meeting.segmentMs = Math.max(meeting.segmentMs, status.elapsedMs)
      const boundary = recordingBoundary(meeting.completedMs, meeting.segmentMs)
      const rotationDeferred = boundary === 'rotate' && AppState.currentState !== 'active'
      if (status.state !== 'interrupted' && (status.state === 'paused' || boundary === 'continue' || rotationDeferred)) {
        show(meeting, status.state)
        return
      }

      // Finalize the native file before opening a replacement. Every completed part has its own recovery journal.
      setBusy(true)
      try {
        const clip = await finishSegment(meeting)
        if (meeting.completedMs >= meetingLimitMs || boundary === 'finish') {
          await persistSegment(meeting, clip)
          active.current = null
          setRecording(idle)
          setRecordingNotice('Two-hour recording limit reached. The meeting was saved.')
        } else if (status.state === 'interrupted') {
          await persistSegment(meeting, clip)
          show(meeting, 'interrupted')
          setRecordingNotice('Recording stopped and the captured audio was saved. Resume to continue this meeting.')
        } else {
          try { await beginSegment(meeting) }
          finally { await persistSegment(meeting, clip) }
        }
      } catch (error) {
        if (!meeting.segmentOpen) show(meeting, 'interrupted')
        throw error
      } finally { setBusy(false) }
    }, false)
    const timer = setInterval(refresh, 1000)
    const listener = AppState.addEventListener('change', state => {
      if (state === 'active') refresh()
    })
    return () => { clearInterval(timer); listener.remove() }
  }, [beginSegment, finishSegment, perform, persistSegment, sessionOpen, show])

  const isRecording = recording.state === 'recording'
  useEffect(() => {
    if (!isRecording || !keepAwake) return
    const awake = keepAwake
    void awake.activate(awakeTag).catch(() => {})
    return () => { void awake.deactivate(awakeTag).catch(() => {}) }
  }, [isRecording])

  return {
    recording, busy, recordingError, recordingNotice,
    start: (title: string) => perform(async () => {
      if (!ready || active.current) return
      if (!device) throw new Error('Recording is unavailable in this app runtime.')
      if (!await device.permission()) throw new Error('Enable microphone access for Omar Studio in iPhone Settings.')
      const meeting: ActiveMeeting = {
        id: makeId(), title: title.trim() || 'Meeting ' + new Date().toLocaleDateString(),
        startedAt: Date.now(), completedMs: 0, segmentMs: 0, segmentOpen: false, recoveryNeeded: false,
      }
      await beginSegment(meeting)
      active.current = meeting
    }),
    pause: () => perform(async () => {
      const meeting = active.current
      if (!meeting?.segmentOpen || !device || recording.state !== 'recording') return
      await device.pause()
      meeting.segmentMs = Math.max(meeting.segmentMs, (await device.status()).elapsedMs)
      show(meeting, 'paused')
    }),
    resume: () => perform(async () => {
      const meeting = active.current
      if (!meeting || !device) return
      if (!meeting.segmentOpen) {
        if (meeting.completedMs >= meetingLimitMs) throw new Error('The two-hour limit was reached. Finish to close this meeting.')
        await beginSegment(meeting)
      } else if (recording.state === 'paused') {
        await device.resume()
        show(meeting, 'recording')
      }
    }),
    stop: () => perform(async () => {
      const meeting = active.current
      if (!meeting) return
      try {
        await persistSegment(meeting, await finishSegment(meeting))
        if (meeting.recoveryNeeded) setRecordingNotice('Reopen Omar Studio to recover the last saved part in history.')
        else if (meeting.completedMs) setRecordingNotice('Meeting saved to history.')
      } finally {
        active.current = null
        setRecording(idle)
      }
    }),
  }
}
