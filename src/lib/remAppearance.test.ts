// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Rem } from '@/types/domain'
import {
  REM_COLOR_OPTIONS,
  REM_ICON_OPTIONS,
  filterRemIcons,
  getRemColorConfig,
  getRemIconOption,
  isValidRemColor,
  isValidRemIconId,
  resolveNoteColorFromTrail,
  resolveRemNoteColor,
} from '@/lib/remAppearance'
import { exportWorkspaceToJson } from '@/lib/exportWorkspace'
import { importJsonBackup } from '@/lib/importWorkspace'
import { mergeSnapshots } from '@/lib/sync/syncMerge'
import type { WorkspaceSnapshot } from '@/lib/sync/types'

const { remStore } = vi.hoisted(() => ({
  remStore: new Map<string, Rem>(),
}))

function createEmptyStoreMock() {
  return {
    clear: async () => undefined,
    bulkPut: async () => undefined,
    toArray: async () => [],
  }
}

vi.mock('@/db/database', () => ({
  db: {
    rems: {
      get: async (id: string) => {
        const found = remStore.get(id)
        return found ? { ...found } : undefined
      },
      update: async (id: string, patch: Partial<Rem>) => {
        const cur = remStore.get(id)
        if (!cur) return 0
        remStore.set(id, { ...cur, ...patch })
        return 1
      },
      clear: async () => {
        remStore.clear()
      },
      bulkPut: async (items: Rem[]) => {
        for (const item of items) {
          remStore.set(item.id, { ...item })
        }
      },
      toArray: async () => [...remStore.values()].map((r) => ({ ...r })),
    },
    remRefs: createEmptyStoreMock(),
    cards: createEmptyStoreMock(),
    reviewLogs: createEmptyStoreMock(),
    examPlans: createEmptyStoreMock(),
    pomoLogs: createEmptyStoreMock(),
    syncOutbox: createEmptyStoreMock(),
    mediaAssets: createEmptyStoreMock(),
    transaction: async (...args: unknown[]) => {
      const fn = args[args.length - 1] as () => Promise<unknown>
      return fn()
    },
  },
}))

import { updateRemAppearance } from '@/db/remRepository'

function makeRem(overrides: Partial<Rem> = {}): Rem {
  return {
    id: 'r1',
    parentId: null,
    orderKey: 'a0',
    type: 'document',
    content: 'Biology',
    portalTargetId: null,
    isPinned: false,
    collapsed: false,
    tags: [],
    createdAt: 1000,
    updatedHlc: '000000010-aaaa',
    deletedAt: null,
    ...overrides,
  }
}

describe('rem appearance (#44)', () => {
  beforeEach(() => {
    remStore.clear()
  })

  it('validates colors, icons, fallbacks, and filters curated icons by keyword/category', () => {
    expect(isValidRemColor('emerald')).toBe(true)
    expect(isValidRemColor('neon-pink')).toBe(false)
    expect(getRemColorConfig('emerald')?.iconClass).toContain('text-emerald')
    expect(getRemColorConfig('invalid')).toBeNull()

    expect(REM_ICON_OPTIONS.length).toBeGreaterThanOrEqual(50)
    expect(isValidRemIconId('dna')).toBe(true)
    expect(isValidRemIconId('pill')).toBe(true)
    expect(isValidRemIconId('sigma')).toBe(true)
    expect(isValidRemIconId('rocket')).toBe(true)
    expect(isValidRemIconId('unknown-icon')).toBe(false)
    expect(getRemIconOption('dna')?.label).toBe('Biology / Genetics')
    expect(getRemIconOption(null)).toBeNull()

    const bioMatches = filterRemIcons('genetics')
    expect(bioMatches.map((m) => m.id)).toContain('dna')
    expect(filterRemIcons('pharmacy').map((m) => m.id)).toContain('pill')
    expect(filterRemIcons('calculus').map((m) => m.id)).toContain('sigma')
    expect(filterRemIcons('startup').map((m) => m.id)).toContain('rocket')
    const stemMatches = filterRemIcons('stem')
    expect(stemMatches.length).toBeGreaterThan(5)
  })

  it('persists doc icon and color via updateRemAppearance, bumps HLC, and ignores folder icon', async () => {
    const doc = makeRem({ id: 'doc-1', type: 'document', updatedHlc: '000000001-local' })
    const folder = makeRem({ id: 'folder-1', type: 'folder', updatedHlc: '000000001-local' })
    remStore.set(doc.id, doc)
    remStore.set(folder.id, folder)

    await updateRemAppearance(doc.id, { icon: 'dna', iconColor: 'emerald' })
    const updatedDoc = remStore.get(doc.id)!
    expect(updatedDoc.icon).toBe('dna')
    expect(updatedDoc.iconColor).toBe('emerald')
    expect(updatedDoc.updatedHlc).not.toBe('000000001-local')

    await updateRemAppearance(folder.id, { icon: 'dna', iconColor: 'sky' })
    const updatedFolder = remStore.get(folder.id)!
    expect(updatedFolder.icon).toBeNull()
    expect(updatedFolder.iconColor).toBe('sky')
    expect(updatedFolder.updatedHlc).not.toBe('000000001-local')
  })

  it('preserves newest icon and iconColor via HLC mergeSnapshots', () => {
    const olderLocal: WorkspaceSnapshot = {
      app: 'openCard',
      version: 1,
      updatedAt: 100,
      deviceId: 'laptop',
      rems: [
        makeRem({
          id: 'doc-1',
          type: 'document',
          icon: 'book-open',
          iconColor: 'slate',
          updatedHlc: '000000010-aaaa',
        }),
      ],
      cards: [],
      reviewLogs: [],
      examPlans: [],
      pomoLogs: [],
    }
    const newerRemote: WorkspaceSnapshot = {
      app: 'openCard',
      version: 1,
      updatedAt: 200,
      deviceId: 'phone',
      rems: [
        makeRem({
          id: 'doc-1',
          type: 'document',
          icon: 'flask-conical',
          iconColor: 'purple',
          updatedHlc: '000000050-bbbb',
        }),
      ],
      cards: [],
      reviewLogs: [],
      examPlans: [],
      pomoLogs: [],
    }

    const merged = mergeSnapshots(olderLocal, newerRemote)
    expect(merged.rems[0].icon).toBe('flask-conical')
    expect(merged.rems[0].iconColor).toBe('purple')
  })

  it('round-trips valid appearance and sanitizes invalid values & folder icons on importJsonBackup', async () => {
    const doc = makeRem({
      id: 'doc-ok',
      type: 'document',
      icon: 'code-2',
      iconColor: 'sky',
    })
    const folder = makeRem({
      id: 'folder-ok',
      type: 'folder',
      iconColor: 'amber',
    })
    const json = exportWorkspaceToJson({
      rems: [doc, folder],
      cards: [],
      examPlans: [],
      reviewLogs: [],
      pomoLogs: [],
    })

    const raw = JSON.parse(json) as { rems: Array<Record<string, unknown>> }
    raw.rems.push({
      ...folder,
      id: 'folder-bad-icon',
      icon: 'dna',
      iconColor: 'not-a-color',
    })

    await importJsonBackup(JSON.stringify(raw), 'replace')

    expect(remStore.get('doc-ok')?.icon).toBe('code-2')
    expect(remStore.get('doc-ok')?.iconColor).toBe('sky')
    expect(remStore.get('folder-ok')?.iconColor).toBe('amber')
    expect(remStore.get('folder-ok')?.icon).toBeUndefined()
    expect(remStore.get('folder-bad-icon')?.icon).toBeNull()
    expect(remStore.get('folder-bad-icon')?.iconColor).toBeNull()
  })

  it('defines all practice color tokens for every REM_COLOR_OPTIONS entry', () => {
    for (const cfg of REM_COLOR_OPTIONS) {
      expect(cfg.pillClass.length).toBeGreaterThan(0)
      expect(cfg.dashedPillClass.length).toBeGreaterThan(0)
      expect(cfg.stepBadgeClass.length).toBeGreaterThan(0)
      expect(cfg.leftBorderClass.length).toBeGreaterThan(0)
      expect(cfg.checkedRowClass.length).toBeGreaterThan(0)
      expect(cfg.checkedRowBgClass.length).toBeGreaterThan(0)
      expect(cfg.checkedBoxClass.length).toBeGreaterThan(0)
      expect(cfg.checkedBarClass.length).toBeGreaterThan(0)
      expect(cfg.occlusionRevealClass.length).toBeGreaterThan(0)
      expect(cfg.occlusionLabelClass.length).toBeGreaterThan(0)
    }
  })

  it('resolves note color preferring document color over folder color and inheriting when unset', () => {
    const folder = makeRem({
      id: 'folder-1',
      type: 'folder',
      parentId: null,
      iconColor: 'sky',
    })
    const docColored = makeRem({
      id: 'doc-1',
      type: 'document',
      parentId: 'folder-1',
      iconColor: 'purple',
    })
    const docUncolored = makeRem({
      id: 'doc-2',
      type: 'document',
      parentId: 'folder-1',
      iconColor: null,
    })
    const docRootUncolored = makeRem({
      id: 'doc-3',
      type: 'document',
      parentId: null,
      iconColor: null,
    })
    const bulletInColoredDoc = makeRem({
      id: 'b-1',
      type: 'bullet',
      parentId: 'doc-1',
    })
    const bulletInInheritedDoc = makeRem({
      id: 'b-2',
      type: 'bullet',
      parentId: 'doc-2',
    })
    const bulletInPlainDoc = makeRem({
      id: 'b-3',
      type: 'bullet',
      parentId: 'doc-3',
    })
    const allRems = [
      folder,
      docColored,
      docUncolored,
      docRootUncolored,
      bulletInColoredDoc,
      bulletInInheritedDoc,
      bulletInPlainDoc,
    ]

    expect(resolveRemNoteColor(allRems, 'b-1')).toBe('purple')
    expect(resolveRemNoteColor(allRems, 'b-2')).toBe('sky')
    expect(resolveRemNoteColor(allRems, 'b-3')).toBeNull()
    expect(resolveRemNoteColor(allRems, null)).toBeNull()
    expect(
      resolveNoteColorFromTrail([
        { iconColor: 'amber' },
        { iconColor: null },
        { iconColor: 'rose' },
      ]),
    ).toBe('rose')
    expect(resolveNoteColorFromTrail([{ iconColor: null }])).toBeNull()
  })
})
