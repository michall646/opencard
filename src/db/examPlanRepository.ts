import { db } from '@/db/database'
import { newId } from '@/lib/tree'
import type { ExamIntensity, ExamPlan } from '@/types/domain'

export async function createExamPlan(params: {
  title: string
  examDate: number
  scopeRemIds: string[]
  intensity: ExamIntensity
}): Promise<ExamPlan> {
  const plan: ExamPlan = {
    id: newId(),
    title: params.title.trim() || 'Untitled Exam',
    examDate: params.examDate,
    scopeRemIds: params.scopeRemIds,
    intensity: params.intensity,
    isActive: true,
    createdAt: Date.now(),
  }
  await db.examPlans.add(plan)
  return plan
}

export async function toggleExamPlanActive(id: string): Promise<void> {
  const plan = await db.examPlans.get(id)
  if (!plan) return
  await db.examPlans.update(id, { isActive: !plan.isActive })
}

export async function updateExamPlanIntensity(
  id: string,
  intensity: ExamIntensity,
): Promise<void> {
  await db.examPlans.update(id, { intensity })
}

export async function updateExamPlan(
  id: string,
  patch: Partial<
    Pick<
      ExamPlan,
      'title' | 'examDate' | 'scopeRemIds' | 'intensity' | 'isActive'
    >
  >,
): Promise<void> {
  const updates: Partial<ExamPlan> = { ...patch }
  if (patch.title !== undefined) {
    updates.title = patch.title.trim() || 'Untitled Exam'
  }
  await db.examPlans.update(id, updates)
}

export async function deleteExamPlan(id: string): Promise<void> {
  await db.examPlans.delete(id)
}
