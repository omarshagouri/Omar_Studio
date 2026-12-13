import { Directory, File, Paths } from 'expo-file-system'
import { device } from './native'
import { makeId, type Attachment } from './model'

type Source = 'files' | 'camera' | 'library'
const folder = () => new Directory(Paths.document, 'StudioAttachments')

export function attachmentFile(attachment: Attachment) {
  if (!/^[a-z0-9]+-[a-z0-9]+(?:\.[a-z0-9]{1,8})?$/.test(attachment.id)) throw new Error('Invalid attachment.')
  return new File(folder(), attachment.id)
}

export async function importAttachment(source: Source): Promise<Attachment | null> {
  let file: File
  if (source === 'files') {
    const picked = await File.pickFileAsync()
    if (picked.canceled) return null
    file = picked.result
  } else {
    if (!device) throw new Error('Photo capture requires the Studio IPA.')
    const uri = await device.pickPhoto(source)
    if (!uri) return null
    file = new File(uri)
  }
  if (!file.exists || file.size <= 0 || file.size > 32 * 1024 * 1024) {
    throw new Error('Choose a nonempty file of at most 32 MB.')
  }
  const extension = /\.([a-z0-9]{1,8})$/i.exec(file.name)?.[1]?.toLowerCase()
  const entry = {
    id: makeId() + (extension ? '.' + extension : ''),
    name: source === 'files' ? file.name : 'Photo.jpg',
    type: file.type || 'application/octet-stream',
  }
  folder().create({ intermediates: true, idempotent: true })
  file.copy(attachmentFile(entry))
  if (source !== 'files') try { file.delete() } catch { /* temporary file cleanup can wait for iOS */ }
  return entry
}
