import { describe, expect, it } from 'vitest'
import {
  applyDeltaToSnapshot,
  buildDeltaFromSnapshots,
  compareHlc,
  hashSnapshot,
  isDeltaEmpty,
  mergeSnapshots,
  shouldAcceptRemoteRecord,
} from '@/lib/sync/syncMerge'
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
})
