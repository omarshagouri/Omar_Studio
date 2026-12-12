import AsyncStorage from '@react-native-async-storage/async-storage'
import { createContext, useContext, useEffect, useRef, useState, type PropsWithChildren } from 'react'
import { ActivityIndicator, Alert } from 'react-native'
import { initialMeetingState, meetingReducer, type Meeting, type MeetingAction, type MeetingState } from './model'

const historyKey = 'omar-studio.meeting-history.v1'
type MeetingSession = MeetingState & { start: () => void; stop: () => void }
const MeetingContext = createContext<MeetingSession | null>(null)

export function MeetingProvider({ children }: PropsWithChildren) {
  const [state, setState] = useState<MeetingState | null>(null)
  const current = useRef(initialMeetingState)
  const writes = useRef(Promise.resolve())
  const storageAvailable = useRef(false)

  useEffect(() => {
    let mounted = true
    async function loadHistory() {
      try {
        const stored = await AsyncStorage.getItem(historyKey)
        const history: Meeting[] = stored ? JSON.parse(stored) : []
        if (!Array.isArray(history)) throw new Error('Invalid meeting history')
        if (!mounted) return
        current.current = { ...initialMeetingState, history }
        storageAvailable.current = true
      } catch {
        if (!mounted) return
        Alert.alert('Meeting history unavailable', 'Meetings can still run, but new history will only be available in this session.')
      }
      if (mounted) setState(current.current)
    }
    void loadHistory()
    return () => { mounted = false }
  }, [])

  function dispatch(action: MeetingAction) {
    const previous = current.current
    const next = meetingReducer(previous, action)
    current.current = next
    setState(next)
    if (storageAvailable.current && previous.history !== next.history) {
      writes.current = writes.current
        .then(() => AsyncStorage.setItem(historyKey, JSON.stringify(next.history)))
        .catch(() => Alert.alert('Meeting history could not be saved', 'This meeting is still available in the current session.'))
    }
  }

  if (!state) return <ActivityIndicator accessibilityLabel="Loading meeting history" />
  return (
    <MeetingContext.Provider value={{
      ...state,
      start: () => dispatch({ type: 'start', at: Date.now() }),
      stop: () => dispatch({ type: 'stop', at: Date.now(), id: String(current.current.history.length) }),
    }}>
      {children}
    </MeetingContext.Provider>
  )
}

export function useMeetingSession() {
  const session = useContext(MeetingContext)
  if (!session) throw new Error('MeetingProvider is required')
  return session
}
