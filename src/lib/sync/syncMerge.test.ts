import { describe, expect, it } from 'vitest'
import {
  compareHlc,
  mergeSnapshots,
  shouldAcceptRemoteRecord,
} from '@/lib/sync/syncMerge'
import type { WorkspaceSnapshot } from '@/lib/sync/types'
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
})
