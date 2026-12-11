import { notifySyncConfigChange } from '@/lib/sync/syncEvents'
import { parseWorkspaceSnapshotJson } from '@/lib/sync/syncMerge'
import type { SyncAdapter } from '@/lib/sync/types'

function isAbortError(err: unknown): boolean {
  if (err instanceof DOMException && err.name === 'AbortError') return true
  return (
    typeof err === 'object' &&
    err !== null &&
    (err as { name?: unknown }).name === 'AbortError'
  )
}

interface FileSystemFileHandleLike {
  getFile: () => Promise<File>
  createWritable: () => Promise<{
    write: (data: string) => Promise<void>
    close: () => Promise<void>
  }>
}

interface PickerWindow extends Window {
  showOpenFilePicker?: (opts?: unknown) => Promise<FileSystemFileHandleLike[]>
  showSaveFilePicker?: (opts?: unknown) => Promise<FileSystemFileHandleLike>
}

let linkedFileHandle: FileSystemFileHandleLike | null = null

export function supportsFileSystemAccess(): boolean {
  const win = window as PickerWindow
  return typeof win.showSaveFilePicker === 'function'
}

export function getLinkedFileStatus(): boolean {
  return linkedFileHandle !== null
}

export async function linkExistingSyncFile(): Promise<boolean> {
  const win = window as PickerWindow
  if (!win.showOpenFilePicker) return false
  try {
    const handles = await win.showOpenFilePicker({
      multiple: false,
      types: [
        {
          description: 'openCard Sync JSON',
          accept: { 'application/json': ['.json'] },
        },
      ],
    })
    if (handles[0]) {
      linkedFileHandle = handles[0]
      notifySyncConfigChange()
      return true
    }
    return false
  } catch (err) {
    if (isAbortError(err)) return false
    throw err
  }
}

export async function createAndLinkSyncFile(): Promise<boolean> {
  const win = window as PickerWindow
  if (!win.showSaveFilePicker) return false
  try {
    const handle = await win.showSaveFilePicker({
      suggestedName: 'opencard-sync.json',
      types: [
        {
          description: 'openCard Sync JSON',
          accept: { 'application/json': ['.json'] },
        },
      ],
    })
    linkedFileHandle = handle
    notifySyncConfigChange()
    return true
  } catch (err) {
    if (isAbortError(err)) return false
    throw err
  }
}

export function unlinkSyncFile(): void {
  linkedFileHandle = null
  notifySyncConfigChange()
}

export function createLocalFileSyncAdapter(): SyncAdapter {
  return {
    id: 'local-file',
    name: 'Cloud Folder File (Drive / Dropbox / iCloud)',
    description:
      'Link a sync file inside your Google Drive, Dropbox, iCloud, or Syncthing folder.',

    isConfigured() {
      return linkedFileHandle !== null
    },

    async pull() {
      if (!linkedFileHandle) {
        return { snapshot: null }
      }
      const file = await linkedFileHandle.getFile()
      const text = await file.text()
      if (!text.trim()) {
        return { snapshot: null }
      }
      const snapshot = parseWorkspaceSnapshotJson(text)
      return { snapshot }
    },

    async push(snapshot) {
      if (!linkedFileHandle) {
        throw new Error('No sync file linked.')
      }
      const writable = await linkedFileHandle.createWritable()
      await writable.write(JSON.stringify(snapshot, null, 2))
      await writable.close()
    },
  }
}
