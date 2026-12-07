import { describe, expect, it } from 'vitest'
import { exportWorkspaceToJson } from '@/lib/exportWorkspace'
import {
  buildOcclusionCardSpecs,
  normalizeOcclusionData,
  normalizeOcclusionMask,
} from '@/lib/imageOcclusion'
import { parseJsonBackup } from '@/lib/importWorkspace'
import { mergeSnapshots } from '@/lib/sync/syncMerge'
import type { WorkspaceSnapshot } from '@/lib/sync/types'
import type { Card, Rem } from '@/types/domain'

function makeRem(overrides: Partial<Rem> = {}): Rem {
  return {
    id: 'r-img',
    parentId: 'doc1',
    orderKey: 'a0',
    type: 'bullet',
    content: '![Heart](media:heart1)',
    portalTargetId: null,
    isPinned: false,
    collapsed: false,
    tags: [],
    createdAt: 0,
    updatedHlc: '000000010-aaaa',
    deletedAt: null,
    ...overrides,
  }
}

describe('imageOcclusion', () => {
  it('normalizes and clamps 0-1 coordinates and rejects degenerate masks', () => {
    expect(
      normalizeOcclusionMask({
        id: 'm1',
        groupIndex: 0,
        x: -0.2,
        y: 0.9,
        width: 0.5,
        height: 0.3,
        label: '  Aorta ',
      }),
    ).toEqual({
      id: 'm1',
      groupIndex: 1,
      x: 0,
      y: 0.9,
      width: 0.5,
      height: 0.1,
      label: 'Aorta',
    })

    expect(
      normalizeOcclusionMask({
        id: 'tiny',
        groupIndex: 1,
        x: 0.2,
        y: 0.2,
        width: 0.005,
        height: 0.2,
      }),
    ).toBeNull()
  })

  it('generates one FSRS card spec per occlusion group preserving mode and masks', () => {
    const rem = makeRem({
      occlusion: {
        imageSrc: 'media:heart1',
        imageAlt: 'Heart Anatomy',
        mode: 'hide_all_guess_one',
        masks: [
          { id: 'm1', groupIndex: 2, x: 0.1, y: 0.1, width: 0.2, height: 0.1, label: 'Left Atrium' },
          { id: 'm2', groupIndex: 1, x: 0.5, y: 0.2, width: 0.2, height: 0.1, label: 'Aorta' },
          { id: 'm3', groupIndex: 2, x: 0.1, y: 0.4, width: 0.2, height: 0.1, label: 'Mitral Valve' },
        ],
      },
    })

    const specs = buildOcclusionCardSpecs(rem)
    expect(specs).toHaveLength(2)
    expect(specs[0]).toMatchObject({
      cardType: 'image_occlusion',
      direction: 'forward',
      clozeIndex: 1,
      prompt: 'Heart Anatomy (c1)',
      answer: 'Aorta',
    })
    expect(specs[0].occlusion?.targetGroupIndex).toBe(1)
    expect(specs[0].occlusion?.masks).toHaveLength(3)

    expect(specs[1]).toMatchObject({
      cardType: 'image_occlusion',
      clozeIndex: 2,
      prompt: 'Heart Anatomy (c2)',
      answer: 'Left Atrium, Mitral Valve',
    })
  })

  it('normalizes data and round-trips occlusion metadata through JSON export/import and HLC sync merge', () => {
    const occlusion = normalizeOcclusionData({
      imageSrc: 'media:m1',
      imageAlt: 'Brain',
      mode: 'hide_one_guess_one',
      masks: [{ id: 'm1', groupIndex: 1, x: 0.2, y: 0.3, width: 0.25, height: 0.15, label: 'Hippocampus' }],
    })
    const rem = makeRem({ occlusion })
    const card: Card = {
      id: 'c-occ-1',
      remId: rem.id,
      cardType: 'image_occlusion',
      direction: 'forward',
      clozeIndex: 1,
      prompt: 'Brain (c1)',
      answer: 'Hippocampus',
      occlusion: {
        imageSrc: 'media:m1',
        mode: 'hide_one_guess_one',
        masks: occlusion.masks,
        targetGroupIndex: 1,
      },
      fsrsState: 'new',
      stability: 0,
      difficulty: 0,
      elapsedDays: 0,
      scheduledDays: 0,
      reps: 0,
      lapses: 0,
      dueAt: 100,
      lastReviewedAt: null,
      suspended: false,
      updatedHlc: '000000010-aaaa',
      deletedAt: null,
    }

    const json = exportWorkspaceToJson({
      rems: [rem],
      cards: [card],
      examPlans: [],
    })
    const parsed = parseJsonBackup(json)
    expect(parsed.rems[0].occlusion).toEqual(occlusion)
    expect(parsed.cards[0].occlusion).toEqual(card.occlusion)

    const localSnap: WorkspaceSnapshot = {
      app: 'openCard',
      version: 1,
      updatedAt: 10,
      deviceId: 'dev-a',
      rems: [],
      cards: [],
      reviewLogs: [],
      examPlans: [],
      pomoLogs: [],
    }
    const remoteSnap: WorkspaceSnapshot = {
      app: 'openCard',
      version: 1,
      updatedAt: 20,
      deviceId: 'dev-b',
      rems: [rem],
      cards: [card],
      reviewLogs: [],
      examPlans: [],
      pomoLogs: [],
    }
    const merged = mergeSnapshots(localSnap, remoteSnap)
    expect(merged.rems[0].occlusion).toEqual(occlusion)
    expect(merged.cards[0].occlusion).toEqual(card.occlusion)
  })
})
