import { db } from '@/db/database'
import { newId } from '@/lib/tree'
import type { PomodoroLog } from '@/types/domain'

export async function recordPomodoroSession(params: {
  targetRemId: string | null
  durationSec: number
  cardsReviewed: number
}): Promise<PomodoroLog> {
  const entry: PomodoroLog = {
    id: newId(),
    targetRemId: params.targetRemId,
    durationSec: params.durationSec,
    cardsReviewed: params.cardsReviewed,
    completedAt: Date.now(),
  }
  await db.pomoLogs.add(entry)
  return entry
}
