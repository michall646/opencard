import { createContext, useContext, useMemo } from 'react'
import type { BlockDropPlacement } from '@/components/editor/outlinerCommands'
import type { BulletDotsMode } from '@/lib/settingsStore'
import type { Card, Rem } from '@/types/domain'

export interface EditorBlockHostApi {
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

export interface EditorDataHostApi {
  allRems: Rem[]
  cardsByRem: Map<string, Card[]>
  nonEmptyChildBulletCountByParent: Map<string, number>
}

export type EditorHostApi = EditorBlockHostApi & EditorDataHostApi

export const EditorBlockHostContext =
  createContext<EditorBlockHostApi | null>(null)
export const EditorDataHostContext =
  createContext<EditorDataHostApi | null>(null)

export function useEditorBlockHost(): EditorBlockHostApi {
  const ctx = useContext(EditorBlockHostContext)
  if (!ctx) {
    throw new Error(
      'useEditorBlockHost must be used within EditorHostProvider',
    )
  }
  return ctx
}

export function useEditorDataHost(): EditorDataHostApi {
  const ctx = useContext(EditorDataHostContext)
  if (!ctx) {
    throw new Error(
      'useEditorDataHost must be used within EditorHostProvider',
    )
  }
  return ctx
}

export function useEditorHost(): EditorHostApi {
  const blockCtx = useEditorBlockHost()
  const dataCtx = useEditorDataHost()
  return useMemo(
    () => ({ ...blockCtx, ...dataCtx }),
    [blockCtx, dataCtx],
  )
}
