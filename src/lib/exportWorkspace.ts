import { exportReferencedMediaAssets } from '@/db/mediaRepository'
import { tableToMarkdown } from '@/lib/tableData'
import {
  loadActiveCssSnippets,
  loadActiveCustomThemes,
} from '@/lib/theme/themeStore'
import type { CssSnippetRecord, CustomThemeRecord } from '@/lib/theme/types'
import { getActiveChildren } from '@/lib/tree'
import type {
  Card,
  ExamPlan,
  PomodoroLog,
  Rem,
  ReviewLog,
  SerializedMediaAsset,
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
      } else if (child.table) {
        const mdTable = tableToMarkdown(child.table)
        const tableLines = mdTable.split('\n').map((l) => `${indent}${l}`)
        lines.push(...tableLines)
        walkBullets(child.id, depth + 1)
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
  mediaAssets?: SerializedMediaAsset[]
  customThemes?: CustomThemeRecord[]
  cssSnippets?: CssSnippetRecord[]
}): string {
  const activeRems = params.rems.filter((r) => r.deletedAt === null)
  const activeCards = params.cards.filter((c) => c.deletedAt === null)
  const activeThemes = (params.customThemes ?? []).filter(
    (t) => t.deletedAt === null,
  )
  const activeSnippets = (params.cssSnippets ?? []).filter(
    (s) => s.deletedAt === null,
  )
  return JSON.stringify(
    {
      app: 'openCard',
      version: 1,
      exportedAt: new Date().toISOString(),
      rems: activeRems,
      cards: activeCards,
      examPlans: params.examPlans,
      reviewLogs: params.reviewLogs ?? [],
      pomoLogs: params.pomoLogs ?? [],
      ...(params.mediaAssets && params.mediaAssets.length > 0
        ? { mediaAssets: params.mediaAssets }
        : {}),
      ...(activeThemes.length > 0 ? { customThemes: activeThemes } : {}),
      ...(activeSnippets.length > 0 ? { cssSnippets: activeSnippets } : {}),
    },
    null,
    2,
  )
}

export async function exportWorkspaceWithMediaToJson(params: {
  rems: Rem[]
  cards: Card[]
  examPlans: ExamPlan[]
  reviewLogs?: ReviewLog[]
  pomoLogs?: PomodoroLog[]
  customThemes?: CustomThemeRecord[]
  cssSnippets?: CssSnippetRecord[]
}): Promise<string> {
  const activeRems = params.rems.filter((r) => r.deletedAt === null)
  const activeCards = params.cards.filter((c) => c.deletedAt === null)
  const mediaAssets = await exportReferencedMediaAssets(activeRems, activeCards)
  return exportWorkspaceToJson({
    ...params,
    mediaAssets,
    customThemes: params.customThemes ?? loadActiveCustomThemes(),
    cssSnippets: params.cssSnippets ?? loadActiveCssSnippets(),
  })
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

export {
  convertOpenCardMathToAnki,
  exportCardsToAnkiDelimited,
} from '@/lib/anki/ankiExporter'
export type { AnkiExportFormat, AnkiExportResult } from '@/lib/anki/types'
