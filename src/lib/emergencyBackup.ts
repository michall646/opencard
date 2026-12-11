import { db } from '@/db/database'
import {
  exportWorkspaceToJson,
  exportWorkspaceWithMediaToJson,
  triggerFileDownload,
} from '@/lib/exportWorkspace'

export const GITHUB_ISSUES_NEW_URL =
  'https://github.com/michall646/opencard/issues/new'

export interface EmergencyBackupResult {
  filename: string
  remCount: number
  cardCount: number
  mediaCount: number
}

export async function exportEmergencyWorkspaceBackup(): Promise<EmergencyBackupResult> {
  const [rems, cards, examPlans, reviewLogs, pomoLogs] = await Promise.all([
    db.rems.toArray(),
    db.cards.toArray(),
    db.examPlans.toArray(),
    db.reviewLogs.toArray(),
    db.pomoLogs.toArray(),
  ])

  let json: string
  let mediaCount = 0

  try {
    json = await exportWorkspaceWithMediaToJson({
      rems,
      cards,
      examPlans,
      reviewLogs,
      pomoLogs,
    })
    try {
      const parsed = JSON.parse(json) as { mediaAssets?: unknown[] }
      if (Array.isArray(parsed.mediaAssets)) {
        mediaCount = parsed.mediaAssets.length
      }
    } catch {
      // Ignore counting failure; download content is already valid JSON
    }
  } catch {
    json = exportWorkspaceToJson({
      rems,
      cards,
      examPlans,
      reviewLogs,
      pomoLogs,
    })
  }

  const dateStamp = new Date().toISOString().slice(0, 10)
  const filename = `opencard-emergency-backup-${dateStamp}.json`
  triggerFileDownload(filename, json, 'application/json;charset=utf-8')

  return {
    filename,
    remCount: rems.filter((r) => r.deletedAt === null).length,
    cardCount: cards.filter((c) => c.deletedAt === null).length,
    mediaCount,
  }
}

export function buildSafeModeUrl(currentHref?: string): string {
  const raw =
    currentHref ??
    (typeof window !== 'undefined' ? window.location.href : 'http://localhost/')
  try {
    const url = new URL(raw)
    url.searchParams.set('safe-mode', '1')
    return url.toString()
  } catch {
    return '?safe-mode=1'
  }
}

export function buildGitHubBugReportUrl(params: {
  title?: string
  errorSummary?: string
  details?: string
}): string {
  const title = params.title?.trim() || 'Bug: Unexpected application error'
  const summary = params.errorSummary?.trim() || 'Unknown error'
  const rawDetails = params.details?.trim() || ''
  const maxDetailsLen = 1200
  const clippedDetails =
    rawDetails.length > maxDetailsLen
      ? `${rawDetails.slice(0, maxDetailsLen)}\n... (truncated)`
      : rawDetails

  const bodyLines = [
    '## What happened',
    'Describe what you were doing when the error occurred:',
    '',
    '## Error summary',
    summary,
  ]

  if (clippedDetails) {
    bodyLines.push('', '## Technical details', '```', clippedDetails, '```')
  }

  const query = new URLSearchParams({
    title,
    body: bodyLines.join('\n'),
  })

  return `${GITHUB_ISSUES_NEW_URL}?${query.toString()}`
}
