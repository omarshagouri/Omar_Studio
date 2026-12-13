import AsyncStorage from '@react-native-async-storage/async-storage'
import { createContext, useContext, useEffect, useRef, useState, type PropsWithChildren } from 'react'
import { emptyWorkspace, parseWorkspace, type WorkspaceData } from './model'

const key = 'omar-studio.workspace.v1'
type Workspace = {
  data: WorkspaceData
  ready: boolean
  error: string
  change: (update: (previous: WorkspaceData) => WorkspaceData) => Promise<boolean>
}
const Context = createContext<Workspace | null>(null)

export function WorkspaceProvider({ children }: PropsWithChildren) {
  const [data, setData] = useState(emptyWorkspace)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const current = useRef(emptyWorkspace)
  const writes = useRef(Promise.resolve())
  useEffect(() => {
    let active = true
    void AsyncStorage.getItem(key).then(stored => {
      const saved = parseWorkspace(stored ?? '')
      if (!active) return
      current.current = saved
      setData(saved)
      setReady(true)
    }).catch(() => {
      if (active) setError('Could not open the workspace. The saved data was preserved.')
    })
    return () => { active = false }
  }, [])

  async function change(update: (previous: WorkspaceData) => WorkspaceData) {
    if (!ready) return false
    const next = update(current.current)
    current.current = next
    setData(next)
    const saved = writes.current.then(() => AsyncStorage.setItem(key, JSON.stringify(next)))
    writes.current = saved.catch(() => {})
    try {
      await saved
      setError('')
      return true
    } catch {
      setError('Could not save the workspace. Keep the app open and try again.')
      return false
    }
  }
  return <Context.Provider value={{ data, ready, error, change }}>{children}</Context.Provider>
}

export function useWorkspace() {
  const workspace = useContext(Context)
  if (!workspace) throw new Error('WorkspaceProvider required')
  return workspace
}
