import { useState } from 'react'
import {
  BookOpen,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  FileText,
  Folder,
  FolderPlus,
  GraduationCap,
  Layers,
  Pin,
  Plus,
  Search,
  Settings,
  Trash2,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  createRem,
  getOrCreateDailyNote,
  softDeleteRem,
  toggleRemCollapsed,
  toggleRemPinned,
  updateRemContent,
} from '@/db/remRepository'
import { t } from '@/lib/i18n'
import type { AppSettings } from '@/lib/settingsStore'
import { collectSubtreeIds, getActiveChildren } from '@/lib/tree'
import { cn } from '@/lib/utils'
import type { Rem } from '@/types/domain'

interface SidebarProps {
  allRems: Rem[]
  dueCount: number
  activeRemId: string | null
  activeMode: 'editor' | 'flashcards' | 'study' | 'exam'
  settings: AppSettings
  onSelectRem: (id: string) => void
  onDeletedActiveRem: (deletedSubtreeIds: Set<string>) => void
  onOpenFlashcards: () => void
  onOpenExam: () => void
  onOpenSearch: () => void
  onOpenSettings: () => void
  onCloseMobile?: () => void
}

export function Sidebar({
  allRems,
  dueCount,
  activeRemId,
  activeMode,
  settings,
  onSelectRem,
  onDeletedActiveRem,
  onOpenFlashcards,
  onOpenExam,
  onOpenSearch,
  onOpenSettings,
  onCloseMobile,
}: SidebarProps) {
  const [creatingInParent, setCreatingInParent] = useState<{
    parentId: string | null
    type: 'folder' | 'document'
  } | null>(null)
  const [newTitle, setNewTitle] = useState('')
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [renameDraft, setRenameDraft] = useState('')

  const pinnedRems = allRems.filter(
    (r) =>
      r.deletedAt === null &&
      r.isPinned &&
      (r.type === 'document' || r.type === 'folder'),
  )

  const rootItems = getActiveChildren(allRems, null).filter(
    (r) => r.type === 'folder' || r.type === 'document',
  )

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
    const children = getActiveChildren(allRems, parentId).filter(
      (r) => r.type === 'folder' || r.type === 'document',
    )

    return (
      <div className="space-y-0.5">
        {children.map((item) => {
          const isFolder = item.type === 'folder'
          const isActive = item.id === activeRemId

          return (
            <div key={item.id}>
              <div
                className={cn(
                  'group flex items-center gap-1 rounded-md px-2 py-1.5 text-sm cursor-pointer transition-colors',
                  isActive
                    ? 'bg-accent text-accent-foreground font-medium'
                    : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground',
                )}
                style={{ paddingLeft: `${depth * 12 + 8}px` }}
                onClick={() => {
                  if (isFolder) {
                    void toggleRemCollapsed(item.id)
                  } else {
                    onSelectRem(item.id)
                    onCloseMobile?.()
                  }
                }}
              >
                {isFolder ? (
                  item.collapsed ? (
                    <ChevronRight className="size-3.5 shrink-0" />
                  ) : (
                    <ChevronDown className="size-3.5 shrink-0" />
                  )
                ) : (
                  <span className="w-3.5 shrink-0" />
                )}

                {isFolder ? (
                  <Folder className="size-4 shrink-0 text-muted-foreground" />
                ) : (
                  <FileText className="size-4 shrink-0 text-muted-foreground" />
                )}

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
                      className="w-full rounded border bg-background px-1.5 py-0.5 text-xs outline-none focus:ring-1 focus:ring-ring"
                    />
                  </form>
                ) : (
                  <span
                    className="truncate flex-1"
                    onDoubleClick={(e) => {
                      e.stopPropagation()
                      setRenamingId(item.id)
                      setRenameDraft(item.content)
                    }}
                  >
                    {item.content || 'Untitled'}
                  </span>
                )}

                <div
                  className="flex sm:opacity-0 sm:group-hover:opacity-100 items-center gap-0.5 transition-opacity"
                  onClick={(e) => e.stopPropagation()}
                >
                  {isFolder && (
                    <button
                      type="button"
                      title="New document in folder"
                      className="p-0.5 rounded hover:bg-background text-muted-foreground hover:text-foreground"
                      onClick={() => {
                        if (item.collapsed) {
                          void toggleRemCollapsed(item.id)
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
                  )}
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
                    }}
                  >
                    <Trash2 className="size-3" />
                  </button>
                </div>
              </div>

              {creatingInParent?.parentId === item.id && (
                <form
                  onSubmit={handleCreateSubmit}
                  className="px-2 py-1"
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
                    className="w-full rounded border bg-background px-2 py-1 text-xs outline-none focus:ring-1 focus:ring-ring"
                  />
                </form>
              )}

              {isFolder && !item.collapsed && renderTree(item.id, depth + 1)}
            </div>
          )
        })}
      </div>
    )
  }

  return (
    <aside className="flex h-full w-64 flex-col border-r bg-card/50">
      <div className="flex items-center justify-between px-4 py-3 border-b">
        <div className="flex items-center gap-2 font-semibold text-sm tracking-tight">
          <Layers className="size-4" />
          <span>openCard</span>
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="size-7"
          title="Search (Ctrl+K)"
          onClick={onOpenSearch}
        >
          <Search className="size-3.5" />
        </Button>
      </div>

      <div className="p-2 space-y-1 border-b">
        <button
          type="button"
          onClick={() => {
            onOpenFlashcards()
            onCloseMobile?.()
          }}
          className={cn(
            'flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-sm transition-colors cursor-pointer',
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
            'flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-sm transition-colors',
            activeMode === 'exam'
              ? 'bg-accent text-accent-foreground font-medium'
              : 'text-muted-foreground hover:bg-accent hover:text-foreground',
          )}
        >
          <GraduationCap className="size-4" />
          <span>{t(settings.language, 'nav.examMode')}</span>
        </button>

        <button
          type="button"
          onClick={() => void handleOpenDailyNote()}
          className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-sm text-muted-foreground hover:bg-accent hover:text-foreground transition-colors"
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
            {pinnedRems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onSelectRem(item.id)
                  onCloseMobile?.()
                }}
                className={cn(
                  'flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-sm transition-colors text-left',
                  item.id === activeRemId
                    ? 'bg-accent text-accent-foreground font-medium'
                    : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground',
                )}
              >
                <Pin className="size-3.5 shrink-0" />
                <span className="truncate">{item.content || 'Untitled'}</span>
              </button>
            ))}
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
                className="p-1 rounded hover:bg-accent text-muted-foreground hover:text-foreground"
                onClick={() => {
                  setCreatingInParent({ parentId: null, type: 'folder' })
                  setNewTitle('')
                }}
              >
                <FolderPlus className="size-3.5" />
              </button>
              <button
                type="button"
                title="New document"
                className="p-1 rounded hover:bg-accent text-muted-foreground hover:text-foreground"
                onClick={() => {
                  setCreatingInParent({ parentId: null, type: 'document' })
                  setNewTitle('')
                }}
              >
                <Plus className="size-3.5" />
              </button>
            </div>
          </div>

          {creatingInParent?.parentId === null && (
            <form onSubmit={handleCreateSubmit} className="px-2 py-1">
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
                className="w-full rounded border bg-background px-2 py-1 text-xs outline-none focus:ring-1 focus:ring-ring"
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
        </div>
      </div>

      {/* Profile & Settings Footer */}
      <div className="border-t p-2 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => {
            onOpenSettings()
            onCloseMobile?.()
          }}
          className="flex items-center gap-2 min-w-0 flex-1 rounded-md px-2 py-1.5 text-left hover:bg-accent transition-colors cursor-pointer"
        >
          <div
            style={{ backgroundColor: settings.profile.accentColor }}
            className="size-6 rounded-full flex items-center justify-center text-white text-[10px] font-semibold shrink-0"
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
            <div className="text-[10px] text-muted-foreground truncate">
              {t(settings.language, 'nav.settings')}
            </div>
          </div>
          <Settings className="size-3.5 text-muted-foreground shrink-0" />
        </button>
      </div>
    </aside>
  )
}
