// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createAndLinkSyncFile,
  createLocalFileSyncAdapter,
  getLinkedFileStatus,
  linkExistingSyncFile,
  unlinkSyncFile,
} from '@/lib/sync/adapters/localFileAdapter'

function setWindowPickers(pickers: {
  showOpenFilePicker?: ReturnType<typeof vi.fn>
  showSaveFilePicker?: ReturnType<typeof vi.fn>
}) {
  const win = window as unknown as {
    showOpenFilePicker?: unknown
    showSaveFilePicker?: unknown
  }
  win.showOpenFilePicker = pickers.showOpenFilePicker
  win.showSaveFilePicker = pickers.showSaveFilePicker
}

function makeFileHandle(content: string) {
  return {
    getFile: async () => ({
      text: async () => content,
    }),
    createWritable: async () => ({
      write: async () => undefined,
      close: async () => undefined,
    }),
  }
}

describe('localFileAdapter', () => {
  beforeEach(() => {
    unlinkSyncFile()
  })

  afterEach(() => {
    unlinkSyncFile()
    setWindowPickers({})
  })

  it('handles AbortError cleanly when cancelling open or save file pickers', async () => {
    const abortErr = new DOMException('The user aborted a request.', 'AbortError')
    setWindowPickers({
      showOpenFilePicker: vi.fn().mockRejectedValue(abortErr),
      showSaveFilePicker: vi.fn().mockRejectedValue(abortErr),
    })

    await expect(linkExistingSyncFile()).resolves.toBe(false)
    expect(getLinkedFileStatus()).toBe(false)

    await expect(createAndLinkSyncFile()).resolves.toBe(false)
    expect(getLinkedFileStatus()).toBe(false)
  })

  it('rethrows unexpected non-abort picker errors', async () => {
    setWindowPickers({
      showOpenFilePicker: vi.fn().mockRejectedValue(new Error('Permission denied')),
      showSaveFilePicker: vi.fn().mockRejectedValue(new Error('Disk full')),
    })

    await expect(linkExistingSyncFile()).rejects.toThrow('Permission denied')
    await expect(createAndLinkSyncFile()).rejects.toThrow('Disk full')
  })

  it('pulls empty files as null and validates pulled openCard snapshot JSON', async () => {
    const adapter = createLocalFileSyncAdapter()

    // Empty file -> null
    setWindowPickers({
      showOpenFilePicker: vi.fn().mockResolvedValue([makeFileHandle('   ')]),
    })
    await expect(linkExistingSyncFile()).resolves.toBe(true)
    await expect(adapter.pull()).resolves.toEqual({ snapshot: null })

    // Valid openCard snapshot
    const valid = {
      app: 'openCard',
      version: 1,
      updatedAt: 1000,
      deviceId: 'dev-1',
      rems: [
        {
          id: 'r1',
          parentId: null,
          orderKey: 'a0',
          type: 'document',
          content: 'Biology',
          portalTargetId: null,
          isPinned: false,
          collapsed: false,
          tags: [],
          createdAt: 1,
          updatedHlc: '000000001-aaaa',
          deletedAt: null,
        },
      ],
      cards: [],
      reviewLogs: [],
      examPlans: [],
      pomoLogs: [],
    }
    setWindowPickers({
      showOpenFilePicker: vi
        .fn()
        .mockResolvedValue([makeFileHandle(JSON.stringify(valid))]),
    })
    await linkExistingSyncFile()
    const pulled = await adapter.pull()
    expect(pulled.snapshot?.rems).toHaveLength(1)
    expect(pulled.snapshot?.rems[0]?.content).toBe('Biology')

    // Malformed JSON
    setWindowPickers({
      showOpenFilePicker: vi.fn().mockResolvedValue([makeFileHandle('{bad json')]),
    })
    await linkExistingSyncFile()
    await expect(adapter.pull()).rejects.toThrow(/malformed JSON/i)

    // Wrong app identifier
    setWindowPickers({
      showOpenFilePicker: vi
        .fn()
        .mockResolvedValue([makeFileHandle(JSON.stringify({ app: 'other', rems: [] }))]),
    })
    await linkExistingSyncFile()
    await expect(adapter.pull()).rejects.toThrow(/Invalid openCard sync file/i)

    // Non-array rems
    setWindowPickers({
      showOpenFilePicker: vi
        .fn()
        .mockResolvedValue([makeFileHandle(JSON.stringify({ app: 'openCard', rems: {} }))]),
    })
    await linkExistingSyncFile()
    await expect(adapter.pull()).rejects.toThrow(/Invalid openCard sync file/i)

    // Non-array cards
    setWindowPickers({
      showOpenFilePicker: vi
        .fn()
        .mockResolvedValue([
          makeFileHandle(JSON.stringify({ app: 'openCard', rems: [], cards: {} })),
        ]),
    })
    await linkExistingSyncFile()
    await expect(adapter.pull()).rejects.toThrow(/"cards" must be an array/i)

    // Invalid rem entry without string id
    setWindowPickers({
      showOpenFilePicker: vi
        .fn()
        .mockResolvedValue([
          makeFileHandle(JSON.stringify({ app: 'openCard', rems: [{ content: 'no id' }] })),
        ]),
    })
    await linkExistingSyncFile()
    await expect(adapter.pull()).rejects.toThrow(/string id/i)
  })
})
