import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ExamPlan } from '@/types/domain'

const { examPlanStore } = vi.hoisted(() => ({
  examPlanStore: new Map<string, ExamPlan>(),
}))

vi.mock('@/db/database', () => ({
  db: {
    examPlans: {
      add: async (plan: ExamPlan) => {
        examPlanStore.set(plan.id, plan)
      },
      get: async (id: string) => examPlanStore.get(id),
      update: async (id: string, patch: Partial<ExamPlan>) => {
        const cur = examPlanStore.get(id)
        if (cur) examPlanStore.set(id, { ...cur, ...patch })
      },
      delete: async (id: string) => {
        examPlanStore.delete(id)
      },
    },
  },
}))

import { createExamPlan, updateExamPlan } from '@/db/examPlanRepository'

describe('examPlanRepository scope enforcement', () => {
  beforeEach(() => {
    examPlanStore.clear()
  })

  it('rejects creating an exam plan with empty scopeRemIds', async () => {
    await expect(
      createExamPlan({
        title: 'Workspace Exam',
        examDate: Date.now() + 86_400_000,
        scopeRemIds: [],
        intensity: 'intensive',
      }),
    ).rejects.toThrow(/at least one folder or document/i)
  })

  it('normalizes duplicate scopeRemIds on create and rejects clearing scope on update', async () => {
    const plan = await createExamPlan({
      title: 'Neuro Midterm',
      examDate: Date.now() + 86_400_000,
      scopeRemIds: ['doc-1', 'doc-1', ''],
      intensity: 'standard',
    })

    expect(plan.scopeRemIds).toEqual(['doc-1'])

    await expect(
      updateExamPlan(plan.id, { scopeRemIds: [] }),
    ).rejects.toThrow(/at least one folder or document/i)

    await updateExamPlan(plan.id, { scopeRemIds: ['doc-1', 'folder-2'] })
    expect(examPlanStore.get(plan.id)?.scopeRemIds).toEqual([
      'doc-1',
      'folder-2',
    ])
  })
})
