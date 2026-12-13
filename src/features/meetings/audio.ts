import { File, Paths } from 'expo-file-system'

export function recordingFile(id: string) {
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)) throw new Error('Invalid recording identifier.')
  return new File(Paths.document, '..', 'Library', 'Application Support', 'OmarStudio', `${id}.m4a`)
}

export async function previewRecording(id: string, title: string) {
  const file = recordingFile(id)
  if (!file.exists) throw new Error('This recording could not be found on the iPhone.')
  if (!await file.canPreview()) throw new Error('iOS cannot play this recording.')
  await file.preview({ title })
}

export function deleteRecording(id: string) {
  const file = recordingFile(id)
  if (file.exists) file.delete()
}
