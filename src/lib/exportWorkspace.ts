import { getActiveChildren } from '@/lib/tree'
import type {
  Card,
  ExamPlan,
  PomodoroLog,
  Rem,
  ReviewLog,
} from '@/types/domain'

export function exportRemTreeToMarkdown(
  allRems: Rem[],
  rootRem: Rem,
): string {
  const lines: string[] = []
  const byId = new Map(allRems.map((r) => [r.id, r]))

  function walkBullets(parentId: string, depth: number) {
    const children = getActiveChildren(allRems, parentId).filter(
      (r) => r.type === 'bullet' || r.type === 'portal',
    )
    for (const child of children) {
      const indent = '  '.repeat(depth)
      if (child.type === 'portal' && child.portalTargetId) {
        const target = byId.get(child.portalTargetId)
        lines.push(`${indent}- [[${target?.content || 'Portal'}]]`)
      } else {
        lines.push(`${indent}- ${child.content}`)
        walkBullets(child.id, depth + 1)
      }
    }
  }

  lines.push(`# ${rootRem.content || 'Untitled'}`)
  lines.push('')
  walkBullets(rootRem.id, 0)
  return lines.join('\n')
}

export function exportWorkspaceToMarkdown(allRems: Rem[]): string {
  const docs = allRems.filter(
    (r) => r.deletedAt === null && r.type === 'document',
  )
  return docs.map((doc) => exportRemTreeToMarkdown(allRems, doc)).join('\n\n---\n\n')
}

export function exportWorkspaceToJson(params: {
  rems: Rem[]
  cards: Card[]
  examPlans: ExamPlan[]
  reviewLogs?: ReviewLog[]
  pomoLogs?: PomodoroLog[]
}): string {
  return JSON.stringify(
    {
      app: 'openCard',
      version: 1,
      exportedAt: new Date().toISOString(),
      rems: params.rems.filter((r) => r.deletedAt === null),
      cards: params.cards.filter((c) => c.deletedAt === null),
      examPlans: params.examPlans,
      reviewLogs: params.reviewLogs ?? [],
      pomoLogs: params.pomoLogs ?? [],
    },
    null,
    2,
  )
}

export function triggerFileDownload(
  filename: string,
  content: string,
  mimeType = 'text/plain;charset=utf-8',
): void {
  const blob = new Blob([content], { type: mimeType })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}
