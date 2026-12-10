import { memo, useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  BookOpen,
  CalendarDays,
  ChevronRight,
  FolderPlus,
  GraduationCap,
  Layers,
  Moon,
  MoreHorizontal,
  Palette,
  PauseCircle,
  Pencil,
  Pin,
  PlayCircle,
  Plus,
  Search,
  Settings,
  Sun,
  Trash2,
  X,
} from 'lucide-react'
import { FloatingPortal } from '@/components/FloatingPortal'
import { RemAppearancePicker } from '@/components/RemAppearancePicker'
import { RemIcon } from '@/components/RemIcon'
import { Button } from '@/components/ui/button'
import {
  createRem,
  getOrCreateDailyNote,
  moveSidebarRem,
  setRemCollapsed,
  setRemDeckDisabled,
  softDeleteRem,
  toggleRemPinned,
  updateRemAppearance,
  updateRemContent,
} from '@/db/remRepository'
import type { RectLike } from '@/lib/floatingPosition'
import { t } from '@/lib/i18n'
import type { AppSettings } from '@/lib/settingsStore'
import { canMoveSidebarRem } from '@/lib/sidebarTree'
import {
  collectSubtreeIds,
  compareOrderKeys,
  getDeckDisabledState,
  getDisabledDeckRemIds,
} from '@/lib/tree'
import { useFloatingPosition } from '@/lib/useFloatingPosition'
import { cn } from '@/lib/utils'
import type { Rem } from '@/types/domain'

interface SidebarProps {
  allRems: Rem[]
  dueCount: number
  soonestExamDaysLeft?: number | null
  trashedCount: number
  activeRemId: string | null
  activeMode: 'editor' | 'flashcards' | 'study' | 'exam'
  settings: AppSettings
  isDark?: boolean
  onToggleTheme?: () => void
  onSelectRem: (id: string) => void
  onDeletedActiveRem: (deletedSubtreeIds: Set<string>) => void
  onDeletedRem: (deleted: {
    id: string
    title: string
    type: 'folder' | 'document'
  }) => void
  onOpenFlashcards: () => void
  onOpenExam: () => void
  onOpenSearch: () => void
  onOpenSettings: () => void
  onOpenTrash: () => void
  onCloseMobile?: () => void
}

const EMPTY_REMS: Rem[] = []

const CollapsibleRegion = memo(function CollapsibleRegion({
  open,
  innerClassName,
  children,
}: {
  open: boolean
  innerClassName?: string
  children: ReactNode
}) {
  const [mounted, setMounted] = useState(open)
  const [animatingIn, setAnimatingIn] = useState(open)

  useEffect(() => {
    if (open && (!mounted || !animatingIn)) {
      const raf = window.requestAnimationFrame(() => {
        setMounted(true)
        setAnimatingIn(true)
      })
      return () => window.cancelAnimationFrame(raf)
    }

    if (!open && mounted) {
      const timer = window.setTimeout(() => {
        setMounted(false)
        setAnimatingIn(false)
      }, 210)
      return () => window.clearTimeout(timer)
    }
  }, [open, mounted, animatingIn])

  if (!open && !mounted) return null

  const visualOpen = open && mounted && animatingIn

  return (
    <div
      data-open={visualOpen ? 'true' : 'false'}
      onTransitionEnd={(e) => {
        if (
          !open &&
          e.target === e.currentTarget &&
          e.propertyName === 'grid-template-rows'
        ) {
          setMounted(false)
          setAnimatingIn(false)
        }
      }}
      className="sidebar-collapsible"
    >
      <div className={cn('sidebar-collapsible-inner', innerClassName)}>
        {children}
      </div>
    </div>
  )
})

function getAvatarForeground(hex: string): string {
  const clean = hex.replace('#', '')
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return '#ffffff'
  const r = Number.parseInt(clean.slice(0, 2), 16) / 255
  const g = Number.parseInt(clean.slice(2, 4), 16) / 255
  const b = Number.parseInt(clean.slice(4, 6), 16) / 255
  const toLinear = (c: number) =>
    c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  const lum = 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b)
  return lum > 0.36 ? '#18181b' : '#ffffff'
}

export const Sidebar = memo(function Sidebar({
  allRems,
  dueCount,
  soonestExamDaysLeft = null,
  trashedCount,
  activeRemId,
  activeMode,
  settings,
  isDark = false,
  onToggleTheme,
  onSelectRem,
  onDeletedActiveRem,
  onDeletedRem,
  onOpenFlashcards,
  onOpenExam,
  onOpenSearch,
  onOpenSettings,
  onOpenTrash,
  onCloseMobile,
}: SidebarProps) {
  const [creatingInParent, setCreatingInParent] = useState<{
    parentId: string | null
    type: 'folder' | 'document'
  } | null>(null)
  const [newTitle, setNewTitle] = useState('')
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [renameDraft, setRenameDraft] = useState('')
  const [mobileActionsId, setMobileActionsId] = useState<string | null>(null)
  const [draggedId, setDraggedId] = useState<string | null>(null)
  const [dropTarget, setDropTarget] = useState<{
    id: string | '__root__'
    placement: 'before' | 'inside' | 'after'
  } | null>(null)
  const [appearanceTarget, setAppearanceTarget] = useState<{
    remId: string
    anchorEl: HTMLElement
  } | null>(null)
  const [contextMenu, setContextMenu] = useState<{
    remId: string
    anchorRect: RectLike
    rowEl: HTMLElement
  } | null>(null)

  const [collapsedOverrides, setCollapsedOverrides] = useState<
    Record<string, { value: boolean; base: boolean }>
  >({})
  const isMobileView = Boolean(onCloseMobile)

  const {
    sidebarNodes,
    pinnedRems,
    childrenByParent,
    disabledRemIds,
    remById,
  } = useMemo(() => {
    const nodes: Rem[] = []
    const pinned: Rem[] = []
    const byId = new Map<string, Rem>()
    const byParent = new Map<string | null, Rem[]>()

    for (const r of allRems) {
      if (r.deletedAt !== null) continue
      if (r.type !== 'folder' && r.type !== 'document') continue
      nodes.push(r)
      byId.set(r.id, r)
      if (r.isPinned) pinned.push(r)
      const list = byParent.get(r.parentId)
      if (list) {
        list.push(r)
      } else {
        byParent.set(r.parentId, [r])
      }
    }

    for (const list of byParent.values()) {
      list.sort((a, b) => compareOrderKeys(a.orderKey, b.orderKey))
    }

    return {
      sidebarNodes: nodes,
      pinnedRems: pinned,
      childrenByParent: byParent,
      disabledRemIds: getDisabledDeckRemIds(nodes),
      remById: byId,
    }
  }, [allRems])

  const contextMenuRem = contextMenu
    ? remById.get(contextMenu.remId) ?? null
    : null

  const { floatingRef: contextMenuRef, style: contextMenuStyle } =
    useFloatingPosition({
      open: contextMenuRem !== null,
      anchorRect: contextMenu?.anchorRect ?? null,
      preferredPlacement: 'bottom',
      align: 'start',
      offset: 4,
      margin: 10,
      fallbackWidth: 210,
      fallbackHeight: 210,
    })

  useEffect(() => {
    if (!contextMenuRem) return
    function handleDown(e: MouseEvent) {
      const target = e.target as Node | null
      if (!target) return
      if (!contextMenuRef.current?.contains(target)) {
        setContextMenu(null)
      }
    }
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setContextMenu(null)
      }
    }
    function handleScroll() {
      setContextMenu(null)
    }
    document.addEventListener('mousedown', handleDown)
    window.addEventListener('keydown', handleKey)
    window.addEventListener('scroll', handleScroll, true)
    return () => {
      document.removeEventListener('mousedown', handleDown)
      window.removeEventListener('keydown', handleKey)
      window.removeEventListener('scroll', handleScroll, true)
    }
  }, [contextMenuRem, contextMenuRef])

  const appearanceRem = appearanceTarget
    ? remById.get(appearanceTarget.remId) ?? null
    : null

  const rootItems = childrenByParent.get(null) ?? EMPTY_REMS

  function isItemCollapsed(item: Rem): boolean {
    const entry = collapsedOverrides[item.id]
    if (entry && entry.base === item.collapsed) {
      return entry.value
    }
    return item.collapsed
  }

  function setFolderCollapsedOptimistic(item: Rem, next: boolean) {
    setCollapsedOverrides((prev) => {
      if (next === item.collapsed) {
        if (!(item.id in prev)) return prev
        const rest = { ...prev }
        delete rest[item.id]
        return rest
      }
      return {
        ...prev,
        [item.id]: { value: next, base: item.collapsed },
      }
    })
    void setRemCollapsed(item.id, next)
  }

  async function handleCreateSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!creatingInParent) return
    const trimmed = newTitle.trim()
    if (!trimmed) {
      setCreatingInParent(null)
      return
    }

    const created = await createRem({
      parentId: creatingInParent.parentId,
      type: creatingInParent.type,
      content: trimmed,
    })

    if (created.type === 'document') {
      await createRem({
        parentId: created.id,
        type: 'bullet',
        content: '',
      })
      onSelectRem(created.id)
      onCloseMobile?.()
    } else if (created.type === 'folder') {
      onSelectRem(created.id)
      onCloseMobile?.()
    }

    setNewTitle('')
    setCreatingInParent(null)
  }

  async function handleOpenDailyNote() {
    const id = await getOrCreateDailyNote()
    onSelectRem(id)
    onCloseMobile?.()
  }

  function renderTree(parentId: string | null, depth = 0) {
    const children = childrenByParent.get(parentId) ?? EMPTY_REMS

    return (
      <div className="space-y-0.5">
        {children.map((item) => {
          const isFolder = item.type === 'folder'
          const itemCollapsed = isFolder ? isItemCollapsed(item) : false
          const isActive = item.id === activeRemId
          const isDisabled = disabledRemIds.has(item.id)
          const isBeingDragged = draggedId === item.id
          const isDropBefore =
            dropTarget?.id === item.id && dropTarget.placement === 'before'
          const isDropAfter =
            dropTarget?.id === item.id && dropTarget.placement === 'after'
          const isDropInside =
            dropTarget?.id === item.id && dropTarget.placement === 'inside'

          return (
            <div key={item.id} className="relative">
              {isDropBefore && (
                <div className="absolute left-2 right-2 top-0 h-0.5 rounded-full bg-primary pointer-events-none z-10" />
              )}
              <div
                draggable={!isMobileView && renamingId !== item.id}
                onDragStart={(e) => {
                  setDraggedId(item.id)
                  e.dataTransfer.setData('text/plain', item.id)
                  e.dataTransfer.effectAllowed = 'move'
                }}
                onDragOver={(e) => {
                  if (!draggedId || draggedId === item.id) return
                  const rect = e.currentTarget.getBoundingClientRect()
                  const ratio =
                    rect.height > 0 ? (e.clientY - rect.top) / rect.height : 0.5
                  let placement: 'before' | 'inside' | 'after'
                  if (isFolder) {
                    placement =
                      ratio < 0.25 ? 'before' : ratio > 0.75 ? 'after' : 'inside'
                  } else {
                    placement = ratio < 0.5 ? 'before' : 'after'
                  }
                  const targetParentId =
                    placement === 'inside' ? item.id : item.parentId
                  if (!canMoveSidebarRem(sidebarNodes, draggedId, targetParentId)) {
                    return
                  }
                  e.preventDefault()
                  e.dataTransfer.dropEffect = 'move'
                  if (
                    dropTarget?.id !== item.id ||
                    dropTarget?.placement !== placement
                  ) {
                    setDropTarget({ id: item.id, placement })
                  }
                }}
                onDragLeave={(e) => {
                  if (
                    !e.currentTarget.contains(e.relatedTarget as Node | null) &&
                    dropTarget?.id === item.id
                  ) {
                    setDropTarget(null)
                  }
                }}
                onDrop={(e) => {
                  e.preventDefault()
                  const sourceId =
                    draggedId || e.dataTransfer.getData('text/plain')
                  const currentTarget = dropTarget
                  setDraggedId(null)
                  setDropTarget(null)
                  if (!sourceId || sourceId === item.id) return

                  const placement =
                    currentTarget?.id === item.id
                      ? currentTarget.placement
                      : isFolder
                        ? 'inside'
                        : 'after'

                  if (placement === 'inside' && isFolder) {
                    void moveSidebarRem(sourceId, item.id)
                  } else if (placement === 'before') {
                    void moveSidebarRem(sourceId, item.parentId, {
                      beforeId: item.id,
                    })
                  } else {
                    void moveSidebarRem(sourceId, item.parentId, {
                      afterId: item.id,
                    })
                  }
                }}
                onDragEnd={() => {
                  setDraggedId(null)
                  setDropTarget(null)
                }}
                className={cn(
                  'group flex items-center gap-1 rounded-md px-3 sm:px-2 py-2.5 sm:py-1.5 text-sm cursor-pointer sidebar-press',
                  isActive
                    ? 'bg-accent text-accent-foreground font-medium'
                    : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground',
                  isBeingDragged && 'opacity-40',
                  isDropInside && 'ring-1 ring-primary bg-primary/10',
                )}
                style={{ paddingLeft: `${depth * 12 + 12}px` }}
                onClick={() => {
                  onSelectRem(item.id)
                  onCloseMobile?.()
                }}
                onContextMenu={(e) => {
                  if (renamingId === item.id) return
                  e.preventDefault()
                  e.stopPropagation()
                  setContextMenu({
                    remId: item.id,
                    anchorRect: {
                      top: e.clientY,
                      bottom: e.clientY,
                      left: e.clientX,
                      right: e.clientX,
                      width: 0,
                      height: 0,
                    },
                    rowEl: e.currentTarget,
                  })
                }}
              >
                {isFolder ? (
                  <button
                    type="button"
                    aria-label={itemCollapsed ? 'Expand folder' : 'Collapse folder'}
                    onClick={(e) => {
                      e.stopPropagation()
                      setFolderCollapsedOptimistic(item, !itemCollapsed)
                    }}
                    className="p-1.5 -ml-1 sm:p-0.5 sm:-ml-0.5 rounded hover:bg-background/80 shrink-0"
                  >
                    <ChevronRight
                      data-expanded={!itemCollapsed ? 'true' : 'false'}
                      className="size-3.5 sidebar-chevron"
                    />
                  </button>
                ) : (
                  <span className="w-3.5 shrink-0" />
                )}

                <RemIcon
                  rem={item}
                  className={cn('size-4 shrink-0', isDisabled && 'opacity-55')}
                />

                {renamingId === item.id ? (
                  <form
                    className="flex-1 min-w-0"
                    onClick={(e) => e.stopPropagation()}
                    onSubmit={async (e) => {
                      e.preventDefault()
                      const trimmed = renameDraft.trim()
                      if (trimmed) {
                        await updateRemContent(item.id, trimmed)
                      }
                      setRenamingId(null)
                    }}
                  >
                    <input
                      autoFocus
                      value={renameDraft}
                      onChange={(e) => setRenameDraft(e.target.value)}
                      onBlur={() => setRenamingId(null)}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') setRenamingId(null)
                      }}
                      className="w-full rounded border bg-background px-1.5 py-0.5 text-base sm:text-xs outline-none focus:ring-1 focus:ring-ring"
                    />
                  </form>
                ) : (
                  <span
                    className={cn('truncate flex-1', isDisabled && 'opacity-65')}
                    onDoubleClick={
                      isMobileView
                        ? undefined
                        : (e) => {
                            e.stopPropagation()
                            setRenamingId(item.id)
                            setRenameDraft(item.content)
                          }
                    }
                  >
                    {item.content || 'Untitled'}
                  </span>
                )}

                {isDisabled && renamingId !== item.id && (
                  <span title="Deck disabled" className="shrink-0 flex items-center">
                    <PauseCircle className="size-3 text-muted-foreground/75" />
                  </span>
                )}

                <div
                  className="hidden sm:flex sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100 items-center gap-0.5 transition-opacity"
                  onClick={(e) => e.stopPropagation()}
                >
                  {isFolder && (
                    <>
                      <button
                        type="button"
                        title="New subfolder"
                        className="p-0.5 rounded hover:bg-background text-muted-foreground hover:text-foreground"
                        onClick={() => {
                          if (itemCollapsed) {
                            setFolderCollapsedOptimistic(item, false)
                          }
                          setCreatingInParent({
                            parentId: item.id,
                            type: 'folder',
                          })
                          setNewTitle('')
                        }}
                      >
                        <FolderPlus className="size-3.5" />
                      </button>
                      <button
                        type="button"
                        title="New document in folder"
                        className="p-0.5 rounded hover:bg-background text-muted-foreground hover:text-foreground"
                        onClick={() => {
                          if (itemCollapsed) {
                            setFolderCollapsedOptimistic(item, false)
                          }
                          setCreatingInParent({
                            parentId: item.id,
                            type: 'document',
                          })
                          setNewTitle('')
                        }}
                      >
                        <Plus className="size-3.5" />
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    title={isFolder ? 'Change folder color' : 'Change icon & color'}
                    aria-label={
                      isFolder
                        ? `Change color for ${item.content || 'folder'}`
                        : `Change icon and color for ${item.content || 'document'}`
                    }
                    className="p-0.5 rounded hover:bg-background text-muted-foreground hover:text-foreground"
                    onClick={(e) => {
                      const el = e.currentTarget
                      setAppearanceTarget((cur) =>
                        cur?.remId === item.id
                          ? null
                          : { remId: item.id, anchorEl: el },
                      )
                    }}
                  >
                    <Palette className="size-3" />
                  </button>
                  <button
                    type="button"
                    title={item.isPinned ? 'Unpin' : 'Pin'}
                    className={cn(
                      'p-0.5 rounded hover:bg-background',
                      item.isPinned
                        ? 'text-foreground'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                    onClick={() => void toggleRemPinned(item.id)}
                  >
                    <Pin className="size-3" />
                  </button>
                  <button
                    type="button"
                    title="Delete"
                    className="p-0.5 rounded hover:bg-background text-muted-foreground hover:text-destructive"
                    onClick={async () => {
                      const subtree = new Set(collectSubtreeIds(allRems, item.id))
                      await softDeleteRem(item.id)
                      if (activeRemId && subtree.has(activeRemId)) {
                        onDeletedActiveRem(subtree)
                      }
                      onDeletedRem({
                        id: item.id,
                        title: item.content || 'Untitled',
                        type: isFolder ? 'folder' : 'document',
                      })
                    }}
                  >
                    <Trash2 className="size-3" />
                  </button>
                </div>

                <button
                  type="button"
                  aria-label={`Actions for ${item.content || 'item'}`}
                  aria-expanded={mobileActionsId === item.id}
                  className={cn(
                    'sm:hidden size-8 -mr-1 inline-flex items-center justify-center rounded-md text-muted-foreground/70 hover:text-foreground shrink-0',
                    mobileActionsId === item.id &&
                      'bg-background/80 text-foreground',
                  )}
                  onClick={(e) => {
                    e.stopPropagation()
                    setMobileActionsId((cur) => (cur === item.id ? null : item.id))
                  }}
                >
                  <MoreHorizontal className="size-4" />
                </button>
              </div>
              {isDropAfter && (
                <div className="absolute left-2 right-2 bottom-0 h-0.5 rounded-full bg-primary pointer-events-none z-10" />
              )}

              <CollapsibleRegion
                open={mobileActionsId === item.id}
                innerClassName="sidebar-mobile-actions-tray"
              >
                <div
                  className="sm:hidden mx-2 mt-1 mb-1.5 flex flex-wrap items-center gap-1 rounded-lg border border-border/60 bg-background/70 p-1.5"
                  onClick={(e) => e.stopPropagation()}
                >
                  {isFolder && (
                    <>
                      <button
                        type="button"
                        title="New subfolder"
                        aria-label="New subfolder"
                        className="h-8 px-2.5 inline-flex items-center gap-1.5 rounded-md text-xs font-medium text-muted-foreground hover:bg-accent hover:text-foreground sidebar-press"
                        onClick={() => {
                          if (itemCollapsed) {
                            setFolderCollapsedOptimistic(item, false)
                          }
                          setCreatingInParent({
                            parentId: item.id,
                            type: 'folder',
                          })
                          setNewTitle('')
                          setMobileActionsId(null)
                        }}
                      >
                        <FolderPlus className="size-3.5" />
                        <span>Folder</span>
                      </button>
                      <button
                        type="button"
                        title="New document in folder"
                        aria-label="New document in folder"
                        className="h-8 px-2.5 inline-flex items-center gap-1.5 rounded-md text-xs font-medium text-muted-foreground hover:bg-accent hover:text-foreground sidebar-press"
                        onClick={() => {
                          if (itemCollapsed) {
                            setFolderCollapsedOptimistic(item, false)
                          }
                          setCreatingInParent({
                            parentId: item.id,
                            type: 'document',
                          })
                          setNewTitle('')
                          setMobileActionsId(null)
                        }}
                      >
                        <Plus className="size-3.5" />
                        <span>Doc</span>
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    title="Rename"
                    aria-label="Rename"
                    className="h-8 px-2.5 inline-flex items-center gap-1.5 rounded-md text-xs font-medium text-muted-foreground hover:bg-accent hover:text-foreground sidebar-press"
                    onClick={() => {
                      setRenamingId(item.id)
                      setRenameDraft(item.content)
                      setMobileActionsId(null)
                    }}
                  >
                    <Pencil className="size-3.5" />
                    <span>Rename</span>
                  </button>
                  <button
                    type="button"
                    title={isFolder ? 'Change folder color' : 'Change icon & color'}
                    aria-label={
                      isFolder
                        ? `Change color for ${item.content || 'folder'}`
                        : `Change icon and color for ${item.content || 'document'}`
                    }
                    className="h-8 px-2.5 inline-flex items-center gap-1.5 rounded-md text-xs font-medium text-muted-foreground hover:bg-accent hover:text-foreground sidebar-press"
                    onClick={(e) => {
                      const el = e.currentTarget
                      setAppearanceTarget((cur) =>
                        cur?.remId === item.id
                          ? null
                          : { remId: item.id, anchorEl: el },
                      )
                    }}
                  >
                    <Palette className="size-3.5" />
                    <span>Icon</span>
                  </button>
                  <button
                    type="button"
                    title={item.isPinned ? 'Unpin' : 'Pin'}
                    aria-label={item.isPinned ? 'Unpin' : 'Pin'}
                    className={cn(
                      'h-8 px-2.5 inline-flex items-center gap-1.5 rounded-md text-xs font-medium hover:bg-accent sidebar-press',
                      item.isPinned
                        ? 'text-foreground'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                    onClick={() => {
                      void toggleRemPinned(item.id)
                      setMobileActionsId(null)
                    }}
                  >
                    <Pin className="size-3.5" />
                    <span>{item.isPinned ? 'Unpin' : 'Pin'}</span>
                  </button>
                  <button
                    type="button"
                    title="Delete"
                    aria-label="Delete"
                    className="h-8 px-2.5 inline-flex items-center gap-1.5 rounded-md text-xs font-medium text-destructive/90 hover:bg-destructive/10 hover:text-destructive sidebar-press"
                    onClick={async () => {
                      const subtree = new Set(collectSubtreeIds(allRems, item.id))
                      setMobileActionsId(null)
                      await softDeleteRem(item.id)
                      if (activeRemId && subtree.has(activeRemId)) {
                        onDeletedActiveRem(subtree)
                      }
                      onDeletedRem({
                        id: item.id,
                        title: item.content || 'Untitled',
                        type: isFolder ? 'folder' : 'document',
                      })
                    }}
                  >
                    <Trash2 className="size-3.5" />
                    <span>Delete</span>
                  </button>
                </div>
              </CollapsibleRegion>

              {creatingInParent?.parentId === item.id && (
                <form
                  onSubmit={handleCreateSubmit}
                  className="px-2 py-1 sidebar-inline-enter"
                  style={{ paddingLeft: `${(depth + 1) * 12 + 24}px` }}
                >
                  <input
                    autoFocus
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    onBlur={() => setCreatingInParent(null)}
                    placeholder={
                      creatingInParent.type === 'folder'
                        ? 'Folder name...'
                        : 'Document title...'
                    }
                    className="w-full rounded border bg-background px-2 py-1 text-base sm:text-xs outline-none focus:ring-1 focus:ring-ring"
                  />
                </form>
              )}

              {isFolder && (childrenByParent.get(item.id)?.length ?? 0) > 0 && (
                <CollapsibleRegion open={!itemCollapsed}>
                  {renderTree(item.id, depth + 1)}
                </CollapsibleRegion>
              )}
            </div>
          )
        })}
      </div>
    )
  }

  return (
    <aside className="flex h-full w-full md:w-64 flex-col md:border-r border-sidebar-border bg-sidebar text-sidebar-foreground">
      <div className="flex items-center justify-between px-4 py-3 border-b">
        <div className="flex items-center gap-2 font-semibold text-sm tracking-tight">
          <Layers className="size-4" />
          <span>openCard</span>
        </div>
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            className="size-9 sm:size-7"
            title="Search (Ctrl+K)"
            aria-label="Search"
            onClick={onOpenSearch}
          >
            <Search className="size-4 sm:size-3.5" />
          </Button>
          {onCloseMobile && (
            <Button
              variant="ghost"
              size="icon"
              className="md:hidden size-9"
              aria-label="Close sidebar"
              onClick={onCloseMobile}
            >
              <X className="size-4" />
            </Button>
          )}
        </div>
      </div>

      <div className="p-2 space-y-1 border-b">
        <button
          type="button"
          onClick={() => {
            onOpenFlashcards()
            onCloseMobile?.()
          }}
          className={cn(
            'flex w-full items-center justify-between rounded-md px-3 sm:px-2.5 py-2.5 sm:py-1.5 text-sm cursor-pointer sidebar-press',
            activeMode === 'flashcards' || activeMode === 'study'
              ? 'bg-accent text-accent-foreground font-medium'
              : 'text-muted-foreground hover:bg-accent hover:text-foreground',
          )}
        >
          <span className="flex items-center gap-2">
            <BookOpen className="size-4" />
            <span>{t(settings.language, 'nav.flashcards')}</span>
          </span>
          {dueCount > 0 && (
            <span className="rounded-full bg-primary text-primary-foreground px-1.5 py-0.5 text-[10px] font-medium leading-none">
              {dueCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            onOpenExam()
            onCloseMobile?.()
          }}
          className={cn(
            'flex w-full items-center justify-between rounded-md px-3 sm:px-2.5 py-2.5 sm:py-1.5 text-sm cursor-pointer sidebar-press',
            activeMode === 'exam'
              ? 'bg-accent text-accent-foreground font-medium'
              : 'text-muted-foreground hover:bg-accent hover:text-foreground',
          )}
        >
          <span className="flex items-center gap-2">
            <GraduationCap className="size-4" />
            <span>{t(settings.language, 'nav.examMode')}</span>
          </span>
          {soonestExamDaysLeft !== null && (
            <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium leading-none tabular-nums text-muted-foreground">
              {soonestExamDaysLeft}d
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => void handleOpenDailyNote()}
          className="flex w-full items-center gap-2 rounded-md px-3 sm:px-2.5 py-2.5 sm:py-1.5 text-sm text-muted-foreground hover:bg-accent hover:text-foreground sidebar-press"
        >
          <CalendarDays className="size-4" />
          <span>{t(settings.language, 'nav.todaysNote')}</span>
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-2 space-y-4">
        {pinnedRems.length > 0 && (
          <div className="space-y-1">
            <div className="px-2 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
              {t(settings.language, 'nav.pinned')}
            </div>
            {pinnedRems.map((item) => {
              const isDisabled = disabledRemIds.has(item.id)
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    onSelectRem(item.id)
                    onCloseMobile?.()
                  }}
                  className={cn(
                    'flex w-full items-center gap-2 rounded-md px-3 sm:px-2.5 py-2.5 sm:py-1.5 text-sm text-left sidebar-press',
                    item.id === activeRemId
                      ? 'bg-accent text-accent-foreground font-medium'
                      : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground',
                  )}
                >
                  <RemIcon
                    rem={item}
                    className={cn('size-3.5 shrink-0', isDisabled && 'opacity-55')}
                  />
                  <span className={cn('truncate flex-1', isDisabled && 'opacity-65')}>
                    {item.content || 'Untitled'}
                  </span>
                  {isDisabled && (
                    <span title="Deck disabled" className="shrink-0 flex items-center">
                      <PauseCircle className="size-3 text-muted-foreground/75" />
                    </span>
                  )}
                  <Pin className="size-3 shrink-0 opacity-45" />
                </button>
              )
            })}
          </div>
        )}

        <div className="space-y-1">
          <div className="flex items-center justify-between px-2">
            <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
              {t(settings.language, 'nav.workspace')}
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                title="New folder"
                aria-label="New folder"
                className="size-8 sm:size-auto sm:p-1 inline-flex items-center justify-center rounded hover:bg-accent text-muted-foreground hover:text-foreground"
                onClick={() => {
                  setCreatingInParent({ parentId: null, type: 'folder' })
                  setNewTitle('')
                }}
              >
                <FolderPlus className="size-4 sm:size-3.5" />
              </button>
              <button
                type="button"
                title="New document"
                aria-label="New document"
                className="size-8 sm:size-auto sm:p-1 inline-flex items-center justify-center rounded hover:bg-accent text-muted-foreground hover:text-foreground"
                onClick={() => {
                  setCreatingInParent({ parentId: null, type: 'document' })
                  setNewTitle('')
                }}
              >
                <Plus className="size-4 sm:size-3.5" />
              </button>
            </div>
          </div>

          {creatingInParent?.parentId === null && (
            <form
              onSubmit={handleCreateSubmit}
              className="px-2 py-1 sidebar-inline-enter"
            >
              <input
                autoFocus
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                onBlur={() => setCreatingInParent(null)}
                placeholder={
                  creatingInParent.type === 'folder'
                    ? 'Folder name...'
                    : 'Document title...'
                }
                className="w-full rounded border bg-background px-2 py-1 text-base sm:text-xs outline-none focus:ring-1 focus:ring-ring"
              />
            </form>
          )}

          {rootItems.length === 0 ? (
            <p className="px-2 py-3 text-xs text-muted-foreground">
              No documents yet.
            </p>
          ) : (
            renderTree(null)
          )}

          {draggedId && (
            <div
              onDragOver={(e) => {
                if (!canMoveSidebarRem(sidebarNodes, draggedId, null)) return
                e.preventDefault()
                e.dataTransfer.dropEffect = 'move'
                if (dropTarget?.id !== '__root__') {
                  setDropTarget({ id: '__root__', placement: 'inside' })
                }
              }}
              onDragLeave={() => {
                if (dropTarget?.id === '__root__') setDropTarget(null)
              }}
              onDrop={(e) => {
                e.preventDefault()
                const sourceId =
                  draggedId || e.dataTransfer.getData('text/plain')
                setDraggedId(null)
                setDropTarget(null)
                if (sourceId) {
                  void moveSidebarRem(sourceId, null)
                }
              }}
              className={cn(
                'mt-2 rounded-md border border-dashed px-2.5 py-2 text-center text-[11px] text-muted-foreground transition-colors',
                dropTarget?.id === '__root__'
                  ? 'border-primary bg-primary/10 text-foreground'
                  : 'border-border/70',
              )}
            >
              Drop here to move to root
            </div>
          )}
        </div>
      </div>

      {/* Trash & Profile/Settings Footer */}
      <div className="border-t p-2 space-y-1">
        <button
          type="button"
          onClick={() => {
            onOpenTrash()
            onCloseMobile?.()
          }}
          className="flex w-full items-center justify-between rounded-md px-3 sm:px-2 py-2.5 sm:py-1.5 text-sm sm:text-xs text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer sidebar-press"
        >
          <span className="flex items-center gap-2">
            <Trash2 className="size-4 sm:size-3.5" />
            <span>Trash</span>
          </span>
          {trashedCount > 0 && (
            <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-foreground">
              {trashedCount}
            </span>
          )}
        </button>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              onOpenSettings()
              onCloseMobile?.()
            }}
            className="flex flex-1 items-center gap-2 min-w-0 rounded-md px-3 sm:px-2 py-2 sm:py-1.5 text-left hover:bg-accent cursor-pointer sidebar-press"
          >
            <div
              style={{
                backgroundColor: settings.profile.accentColor,
                color: getAvatarForeground(settings.profile.accentColor),
              }}
              className="size-7 sm:size-6 rounded-full flex items-center justify-center text-[11px] font-semibold shrink-0"
            >
              {(settings.profile.displayName || 'S')
                .trim()
                .slice(0, 2)
                .toUpperCase()}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-medium truncate">
                {settings.profile.displayName || 'Student'}
              </div>
              <div className="text-[11px] text-muted-foreground truncate">
                {t(settings.language, 'nav.settings')}
              </div>
            </div>
            <Settings className="size-4 sm:size-3.5 text-muted-foreground shrink-0" />
          </button>

          {onToggleTheme && (
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label="Toggle theme"
              title={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
              className="md:hidden size-10 shrink-0 rounded-lg border border-border/60 bg-background/50 inline-flex items-center justify-center text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer sidebar-press"
            >
              {isDark ? <Sun className="size-4" /> : <Moon className="size-4" />}
            </button>
          )}
        </div>
      </div>

      {appearanceTarget && appearanceRem && (
        <RemAppearancePicker
          key={appearanceRem.id}
          open
          anchorEl={appearanceTarget.anchorEl}
          rem={appearanceRem}
          onSelect={(patch) => void updateRemAppearance(appearanceRem.id, patch)}
          onClose={() => setAppearanceTarget(null)}
        />
      )}

      {contextMenuRem && contextMenu && (() => {
        const isCtxFolder = contextMenuRem.type === 'folder'
        const ctxDisabledState = getDeckDisabledState(allRems, contextMenuRem.id)
        return (
          <FloatingPortal>
            <div
              ref={contextMenuRef}
              role="menu"
              data-testid="sidebar-context-menu"
              style={contextMenuStyle}
              className="w-52 rounded-xl border bg-popover p-1.5 text-popover-foreground shadow-xl z-50 space-y-0.5 sidebar-context-menu"
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setRenamingId(contextMenuRem.id)
                  setRenameDraft(contextMenuRem.content)
                  setContextMenu(null)
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs hover:bg-accent cursor-pointer"
              >
                <Pencil className="size-3.5 text-muted-foreground shrink-0" />
                <span>Rename</span>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  void toggleRemPinned(contextMenuRem.id)
                  setContextMenu(null)
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs hover:bg-accent cursor-pointer"
              >
                <Pin className="size-3.5 text-muted-foreground shrink-0" />
                <span>{contextMenuRem.isPinned ? 'Unpin' : 'Pin'}</span>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const rowEl = contextMenu.rowEl
                  setContextMenu(null)
                  setAppearanceTarget({
                    remId: contextMenuRem.id,
                    anchorEl: rowEl,
                  })
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs hover:bg-accent cursor-pointer"
              >
                <Palette className="size-3.5 text-muted-foreground shrink-0" />
                <span>
                  {isCtxFolder ? 'Change folder color' : 'Change icon & color'}
                </span>
              </button>

              <div className="my-1 border-t border-border/60" />

              {ctxDisabledState.inheritedFrom ? (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    void setRemDeckDisabled(
                      ctxDisabledState.inheritedFrom!.id,
                      false,
                    )
                    setContextMenu(null)
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs hover:bg-accent cursor-pointer"
                >
                  <PlayCircle className="size-3.5 text-muted-foreground shrink-0" />
                  <span className="truncate">
                    Enable &ldquo;
                    {ctxDisabledState.inheritedFrom.content || 'Untitled'}
                    &rdquo;
                  </span>
                </button>
              ) : ctxDisabledState.selfDisabled ? (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    void setRemDeckDisabled(contextMenuRem.id, false)
                    setContextMenu(null)
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs hover:bg-accent cursor-pointer"
                >
                  <PlayCircle className="size-3.5 text-muted-foreground shrink-0" />
                  <span>{isCtxFolder ? 'Enable folder' : 'Enable deck'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    void setRemDeckDisabled(contextMenuRem.id, true)
                    setContextMenu(null)
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs hover:bg-accent cursor-pointer"
                >
                  <PauseCircle className="size-3.5 text-muted-foreground shrink-0" />
                  <span>{isCtxFolder ? 'Disable folder' : 'Disable deck'}</span>
                </button>
              )}

              <div className="my-1 border-t border-border/60" />

              <button
                type="button"
                role="menuitem"
                onClick={async () => {
                  setContextMenu(null)
                  const subtree = new Set(
                    collectSubtreeIds(allRems, contextMenuRem.id),
                  )
                  await softDeleteRem(contextMenuRem.id)
                  if (activeRemId && subtree.has(activeRemId)) {
                    onDeletedActiveRem(subtree)
                  }
                  onDeletedRem({
                    id: contextMenuRem.id,
                    title: contextMenuRem.content || 'Untitled',
                    type: isCtxFolder ? 'folder' : 'document',
                  })
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-destructive hover:bg-destructive/10 cursor-pointer"
              >
                <Trash2 className="size-3.5 shrink-0" />
                <span>Delete</span>
              </button>
            </div>
          </FloatingPortal>
        )
      })()}
    </aside>
  )
})
