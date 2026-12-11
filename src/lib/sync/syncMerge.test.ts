import { describe, expect, it } from 'vitest'
import {
  applyDeltaToSnapshot,
  buildDeltaFromSnapshots,
  buildPurgedCardTombstone,
  buildPurgedRemTombstone,
  compareHlc,
  hashSnapshot,
  hashSnapshotParts,
  isDeltaEmpty,
  mergeSnapshots,
  serializeSortedById,
  shouldAcceptRemoteRecord,
} from '@/lib/sync/syncMerge'
import { getBuiltinTheme } from '@/lib/theme/presets'
import type { CssSnippetRecord, CustomThemeRecord } from '@/lib/theme/types'
import type { WorkspaceDelta, WorkspaceSnapshot } from '@/lib/sync/types'
import type { Rem } from '@/types/domain'

function makeRem(id: string, content: string, updatedHlc: string, deletedAt: number | null = null): Rem {
  return {
    id,
    parentId: null,
    orderKey: 'a0',
    type: 'bullet',
    content,
    portalTargetId: null,
    isPinned: false,
    collapsed: false,
    tags: [],
    createdAt: 0,
    updatedHlc,
    deletedAt,
  }
}

describe('syncMerge', () => {
  it('orders zero-padded HLCs and prefers tombstones on exact ties', () => {
    expect(compareHlc('000abc123-0001', '000abc124-0001')).toBe(-1)

    const local = makeRem('r1', 'Keep', '000abc123-0001', null)
    const remoteDeletedSameHlc = makeRem('r1', 'Keep', '000abc123-0001', 9999)
    expect(shouldAcceptRemoteRecord(local, remoteDeletedSameHlc)).toBe(true)
    expect(shouldAcceptRemoteRecord(remoteDeletedSameHlc, local)).toBe(false)
  })

  it('merges offline snapshots from two devices without losing unique records', () => {
    const local: WorkspaceSnapshot = {
      app: 'openCard',
      version: 1,
      updatedAt: 100,
      deviceId: 'laptop',
      rems: [
        makeRem('r1', 'Old local', '000000010-aaaa'),
        makeRem('r2', 'Created on laptop', '000000020-aaaa'),
      ],
      cards: [],
      reviewLogs: [
        {
          id: 'log1',
          cardId: 'c1',
          rating: 3,
          elapsedMs: 1200,
          reviewedAt: 10,
          stateBefore: 'new',
          stateAfter: 'learning',
        },
      ],
      examPlans: [],
      pomoLogs: [],
    }

    const remote: WorkspaceSnapshot = {
      app: 'openCard',
      version: 1,
      updatedAt: 200,
      deviceId: 'phone',
      rems: [
        makeRem('r1', 'Newer on phone', '000000030-bbbb'),
        makeRem('r3', 'Created on phone', '000000025-bbbb'),
      ],
      cards: [],
      reviewLogs: [
        {
          id: 'log2',
          cardId: 'c1',
          rating: 4,
          elapsedMs: 900,
          reviewedAt: 20,
          stateBefore: 'learning',
          stateAfter: 'review',
        },
      ],
      examPlans: [],
      pomoLogs: [],
    }

    const merged = mergeSnapshots(local, remote)
    expect(merged.rems.find((r) => r.id === 'r1')?.content).toBe('Newer on phone')
    expect(merged.rems.map((r) => r.id).sort()).toEqual(['r1', 'r2', 'r3'])
    expect(merged.reviewLogs.map((l) => l.id).sort()).toEqual(['log1', 'log2'])
  })

  it('produces compact deterministic hashes sensitive to log and rem changes', () => {
    const base = {
      rems: [makeRem('r1', 'Alpha', '000000010-aaaa')],
      cards: [],
      reviewLogs: [
        {
          id: 'log1',
          cardId: 'c1',
          rating: 3 as const,
          elapsedMs: 500,
          reviewedAt: 100,
          stateBefore: 'new' as const,
          stateAfter: 'learning' as const,
        },
      ],
      examPlans: [],
      pomoLogs: [],
    }

    const h1 = hashSnapshot(base)
    const hSame = hashSnapshot({
      ...base,
      rems: [...base.rems],
    })
    const hEditedRem = hashSnapshot({
      ...base,
      rems: [makeRem('r1', 'Alpha edited', '000000011-aaaa')],
    })
    const hEditedLog = hashSnapshot({
      ...base,
      reviewLogs: [{ ...base.reviewLogs[0], rating: 4 }],
    })

    expect(h1).toMatch(/^[0-9a-f]{16}$/)
    expect(hSame).toBe(h1)
    expect(hEditedRem).not.toBe(h1)
    expect(hEditedLog).not.toBe(h1)
  })

  it('applies incremental deltas including exam plan updates and hard deletes', () => {
    const base: WorkspaceSnapshot = {
      app: 'openCard',
      version: 1,
      updatedAt: 100,
      deviceId: 'laptop',
      rems: [
        makeRem('r1', 'Keep newer', '000000050-aaaa'),
        makeRem('r2', 'Old text', '000000010-aaaa'),
      ],
      cards: [],
      reviewLogs: [
        {
          id: 'log1',
          cardId: 'c1',
          rating: 3,
          elapsedMs: 1000,
          reviewedAt: 50,
          stateBefore: 'new',
          stateAfter: 'learning',
        },
      ],
      examPlans: [
        {
          id: 'p1',
          title: 'Midterm',
          examDate: 9999,
          scopeRemIds: ['r1'],
          intensity: 'standard',
          isActive: true,
          createdAt: 10,
        },
        {
          id: 'p2',
          title: 'Delete me',
          examDate: 8888,
          scopeRemIds: [],
          intensity: 'cram',
          isActive: true,
          createdAt: 11,
        },
      ],
      pomoLogs: [],
    }

    const delta: WorkspaceDelta = {
      app: 'openCard',
      kind: 'delta',
      version: 1,
      id: '000000060-phone',
      createdAt: 200,
      deviceId: 'phone',
      rems: [
        makeRem('r1', 'Stale phone edit', '000000020-bbbb'),
        makeRem('r2', 'Newer phone edit', '000000060-bbbb'),
      ],
      cards: [],
      reviewLogs: [],
      examPlans: [
        {
          id: 'p1',
          title: 'Midterm',
          examDate: 9999,
          scopeRemIds: ['r1'],
          intensity: 'intensive',
          isActive: false,
          createdAt: 10,
        },
      ],
      pomoLogs: [],
      deletedExamPlanIds: ['p2'],
      deletedReviewLogIds: ['log1'],
    }

    const next = applyDeltaToSnapshot(base, delta)
    expect(next.rems.find((r) => r.id === 'r1')?.content).toBe('Keep newer')
    expect(next.rems.find((r) => r.id === 'r2')?.content).toBe('Newer phone edit')
    expect(next.examPlans).toHaveLength(1)
    expect(next.examPlans[0]?.intensity).toBe('intensive')
    expect(next.examPlans[0]?.isActive).toBe(false)
    expect(next.reviewLogs).toHaveLength(0)

    const diff = buildDeltaFromSnapshots(next, base, 'phone', 'd-diff')
    expect(isDeltaEmpty(diff)).toBe(false)
    expect(diff.rems.map((r) => r.id)).toEqual(['r2'])
  })

  it('merges customThemes and cssSnippets via HLC + tombstones and updates snapshot hash', () => {
    const baseTheme: CustomThemeRecord = {
      ...getBuiltinTheme('nord-dark')!,
      id: 't1',
      name: 'Nord Old',
      builtIn: false,
      createdAt: 1,
      updatedHlc: '000000010-aaaa',
      deletedAt: null,
    }
    const newerTheme: CustomThemeRecord = {
      ...baseTheme,
      name: 'Nord New',
      updatedHlc: '000000020-bbbb',
    }
    const snippet: CssSnippetRecord = {
      id: 's1',
      name: 'Snippet 1',
      css: 'body {}',
      enabled: true,
      order: 0,
      createdAt: 1,
      updatedHlc: '000000015-aaaa',
      deletedAt: null,
    }

    const local: WorkspaceSnapshot = {
      app: 'openCard',
      version: 1,
      updatedAt: 100,
      deviceId: 'laptop',
      rems: [],
      cards: [],
      reviewLogs: [],
      examPlans: [],
      pomoLogs: [],
      customThemes: [baseTheme],
      cssSnippets: [snippet],
    }

    const remote: WorkspaceSnapshot = {
      app: 'openCard',
      version: 1,
      updatedAt: 200,
      deviceId: 'phone',
      rems: [],
      cards: [],
      reviewLogs: [],
      examPlans: [],
      pomoLogs: [],
      customThemes: [newerTheme],
      cssSnippets: [{ ...snippet, updatedHlc: '000000030-bbbb', deletedAt: 500 }],
    }

    const merged = mergeSnapshots(local, remote)
    expect(merged.customThemes?.[0]?.name).toBe('Nord New')
    expect(merged.cssSnippets?.[0]?.deletedAt).toBe(500)
    expect(hashSnapshot(local)).not.toBe(hashSnapshot(merged))

    const delta = buildDeltaFromSnapshots(remote, local, 'phone', 'd1')
    expect(isDeltaEmpty(delta)).toBe(false)
    expect(delta.customThemes).toHaveLength(1)
    expect(delta.cssSnippets).toHaveLength(1)

    const applied = applyDeltaToSnapshot(local, delta)
    expect(applied.customThemes?.[0]?.name).toBe('Nord New')
    expect(applied.cssSnippets?.[0]?.deletedAt).toBe(500)
  })

  it('hashSnapshotParts matches hashSnapshot identically with and without optional themes/snippets', () => {
    const rems = [
      makeRem('r2', 'Beta', '000000020-bbbb'),
      makeRem('r1', 'Alpha', '000000010-aaaa'),
    ]
    const reviewLogs = [
      {
        id: 'log2',
        cardId: 'c1',
        rating: 4 as const,
        elapsedMs: 400,
        reviewedAt: 200,
        stateBefore: 'learning' as const,
        stateAfter: 'review' as const,
      },
      {
        id: 'log1',
        cardId: 'c1',
        rating: 3 as const,
        elapsedMs: 500,
        reviewedAt: 100,
        stateBefore: 'new' as const,
        stateAfter: 'learning' as const,
      },
    ]

    const baseHash = hashSnapshot({
      rems,
      cards: [],
      reviewLogs,
      examPlans: [],
      pomoLogs: [],
    })
    const basePartsHash = hashSnapshotParts({
      remsJson: serializeSortedById(rems),
      cardsJson: serializeSortedById([]),
      reviewLogsJson: serializeSortedById(reviewLogs),
      examPlansJson: serializeSortedById([]),
      pomoLogsJson: serializeSortedById([]),
    })
    expect(basePartsHash).toBe(baseHash)

    const theme: CustomThemeRecord = {
      ...getBuiltinTheme('nord-dark')!,
      id: 't1',
      name: 'Nord Custom',
      builtIn: false,
      createdAt: 1,
      updatedHlc: '000000010-aaaa',
      deletedAt: null,
    }
    const snippet: CssSnippetRecord = {
      id: 's1',
      name: 'Snippet',
      css: 'body {}',
      enabled: true,
      order: 0,
      createdAt: 1,
      updatedHlc: '000000015-aaaa',
      deletedAt: null,
    }

    const fullHash = hashSnapshot({
      rems,
      cards: [],
      reviewLogs,
      examPlans: [],
      pomoLogs: [],
      customThemes: [theme],
      cssSnippets: [snippet],
    })
    const fullPartsHash = hashSnapshotParts({
      remsJson: serializeSortedById(rems),
      cardsJson: serializeSortedById([]),
      reviewLogsJson: serializeSortedById(reviewLogs),
      examPlansJson: serializeSortedById([]),
      pomoLogsJson: serializeSortedById([]),
      customThemesJson: serializeSortedById([theme]),
      cssSnippetsJson: serializeSortedById([snippet]),
    })
    expect(fullPartsHash).toBe(fullHash)
  })

  it('orders purged tombstones over soft-deleted and active records on HLC ties and prunes orphaned media', () => {
    const active = makeRem('r1', '![Img](media:m1)', '000000010-aaaa', null)
    const softDeleted: Rem = {
      ...active,
      deletedAt: 500,
    }
    const purged = buildPurgedRemTombstone(softDeleted, 900, '000000010-aaaa')

    expect(shouldAcceptRemoteRecord(active, softDeleted)).toBe(true)
    expect(shouldAcceptRemoteRecord(softDeleted, purged)).toBe(true)
    expect(shouldAcceptRemoteRecord(active, purged)).toBe(true)
    expect(shouldAcceptRemoteRecord(purged, softDeleted)).toBe(false)
    expect(shouldAcceptRemoteRecord(purged, active)).toBe(false)

    // Restore after soft-delete wins when its HLC is strictly newer
    const restored: Rem = {
      ...active,
      deletedAt: null,
      updatedHlc: '000000020-aaaa',
    }
    expect(shouldAcceptRemoteRecord(softDeleted, restored)).toBe(true)

    const card = buildPurgedCardTombstone(
      {
        id: 'c1',
        remId: 'r1',
        cardType: 'basic',
        direction: 'forward',
        clozeIndex: null,
        prompt: 'Q ![Img](media:m1)',
        answer: 'A',
        fsrsState: 'review',
        stability: 5,
        difficulty: 3,
        elapsedDays: 1,
        scheduledDays: 4,
        reps: 2,
        lapses: 0,
        dueAt: 1000,
        lastReviewedAt: 900,
        suspended: false,
        updatedHlc: '000000010-aaaa',
        deletedAt: 500,
      },
      900,
      '000000030-aaaa',
    )
    expect(card.prompt).toBe('')
    expect(card.answer).toBe('')
    expect(card.purgedAt).toBe(900)

    const localSnap: WorkspaceSnapshot = {
      app: 'openCard',
      version: 1,
      updatedAt: 100,
      deviceId: 'dev-a',
      rems: [purged, makeRem('r2', '![Keep](media:m2)', '000000015-aaaa')],
      cards: [card],
      reviewLogs: [],
      examPlans: [],
      pomoLogs: [],
      mediaAssets: [
        {
          id: 'm1',
          mimeType: 'image/png',
          dataBase64: 'AQID',
          size: 3,
          width: 10,
          height: 10,
          createdAt: 1,
        },
        {
          id: 'm2',
          mimeType: 'image/png',
          dataBase64: 'BAUG',
          size: 3,
          width: 10,
          height: 10,
          createdAt: 2,
        },
      ],
    }

    const remoteSnap: WorkspaceSnapshot = {
      app: 'openCard',
      version: 1,
      updatedAt: 90,
      deviceId: 'dev-b',
      rems: [active],
      cards: [],
      reviewLogs: [],
      examPlans: [],
      pomoLogs: [],
      mediaAssets: [localSnap.mediaAssets![0]!],
    }

    const merged = mergeSnapshots(localSnap, remoteSnap)
    expect(merged.rems.find((r) => r.id === 'r1')?.purgedAt).toBe(900)
    expect(merged.rems.find((r) => r.id === 'r1')?.content).toBe('')
    expect(merged.mediaAssets?.map((m) => m.id)).toEqual(['m2'])
  })
})
