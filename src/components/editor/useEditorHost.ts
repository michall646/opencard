import { createContext, useContext } from 'react'
import type { BlockDropPlacement } from '@/components/editor/outlinerCommands'
import type { BulletDotsMode } from '@/lib/settingsStore'
import type { Card, Rem } from '@/types/domain'

export interface EditorHostApi {
  allRems: Rem[]
  cardsByRem: Map<string, Card[]>
  draggingRemId: string | null
  bulletDots: BulletDotsMode
  openBlockMenuRemId: string | null
  onDragBlockStart: (remId: string) => void
  onDragBlockEnd: () => void
  onMoveBlock: (
    sourceId: string,
    targetId: string,
    placement: BlockDropPlacement,
  ) => void
  onOpenCardConfig: (remId: string, anchorRect: DOMRect) => void
  onOpenReference: (title: string) => void
  onZoomRem: (remId: string) => void
  onOpenBlockMenu: (remId: string, anchorRect: DOMRect) => void
  onInsertBlockBelow: (remId: string, openSlash?: boolean) => void
  onRemovePortal: (remId: string) => void
  onOpenOcclusionEditor?: (remId: string, imageSrc: string, imageAlt?: string) => void
}

export const EditorHostContext = createContext<EditorHostApi | null>(null)

export function useEditorHost(): EditorHostApi {
  const ctx = useContext(EditorHostContext)
  if (!ctx) {
    throw new Error('useEditorHost must be used within EditorHostProvider')
  }
  return ctx
}
