import { useEffect } from 'react'
import { Command } from 'cmdk'
import {
  CalendarDays,
  FileText,
  Folder,
  Hash,
  Moon,
  Plus,
  Search,
  Sun,
} from 'lucide-react'
import {
  createRem,
  getOrCreateDailyNote,
  toggleRemCollapsed,
} from '@/db/remRepository'
import { getActiveChildren } from '@/lib/tree'
import type { Rem } from '@/types/domain'

interface CommandPaletteProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  allRems: Rem[]
  dark: boolean
  onToggleTheme: () => void
  onSelectRem: (id: string) => void
}

export function CommandPalette({
  open,
  onOpenChange,
  allRems,
  dark,
  onToggleTheme,
  onSelectRem,
}: CommandPaletteProps) {
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        onOpenChange(!open)
        return
      }
      if (open && e.key === 'Escape') {
        e.preventDefault()
        onOpenChange(false)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [open, onOpenChange])

  if (!open) return null

  const activeRems = allRems.filter((r) => r.deletedAt === null)
  const documents = activeRems.filter(
    (r) => r.type === 'document' || r.type === 'folder',
  )
  const bullets = activeRems.filter(
    (r) => r.type === 'bullet' && r.content.trim().length > 0,
  )

  async function handleNewDocument() {
    const doc = await createRem({
      parentId: null,
      type: 'document',
      content: 'Untitled Document',
    })
    await createRem({
      parentId: doc.id,
      type: 'bullet',
      content: '',
    })
    onSelectRem(doc.id)
    onOpenChange(false)
  }

  async function handleDailyNote() {
    const id = await getOrCreateDailyNote()
    onSelectRem(id)
    onOpenChange(false)
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-start justify-center pt-[15vh] px-4"
      onClick={() => onOpenChange(false)}
    >
      <div
        className="w-full max-w-lg rounded-xl border bg-popover text-popover-foreground shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <Command className="w-full">
          <div className="flex items-center border-b px-3">
            <Search className="size-4 text-muted-foreground shrink-0 mr-2" />
            <Command.Input
              autoFocus
              placeholder="Search folders, documents, bullets, or actions..."
              className="flex h-11 w-full bg-transparent py-3 text-sm outline-none placeholder:text-muted-foreground"
            />
          </div>

          <Command.List className="max-h-80 overflow-y-auto p-2 space-y-2">
            <Command.Empty className="py-6 text-center text-sm text-muted-foreground">
              No matching results.
            </Command.Empty>

            <Command.Group
              heading="Quick Actions"
              className="text-[11px] font-medium text-muted-foreground px-1"
            >
              <Command.Item
                onSelect={() => void handleDailyNote()}
                className="flex items-center gap-2 rounded-md px-2 py-2 text-sm text-foreground cursor-pointer aria-selected:bg-accent"
              >
                <CalendarDays className="size-4 text-muted-foreground" />
                <span>Open Today&apos;s Daily Note</span>
              </Command.Item>
              <Command.Item
                onSelect={() => void handleNewDocument()}
                className="flex items-center gap-2 rounded-md px-2 py-2 text-sm text-foreground cursor-pointer aria-selected:bg-accent"
              >
                <Plus className="size-4 text-muted-foreground" />
                <span>Create New Document</span>
              </Command.Item>
              <Command.Item
                onSelect={() => {
                  onToggleTheme()
                  onOpenChange(false)
                }}
                className="flex items-center gap-2 rounded-md px-2 py-2 text-sm text-foreground cursor-pointer aria-selected:bg-accent"
              >
                {dark ? (
                  <Sun className="size-4 text-muted-foreground" />
                ) : (
                  <Moon className="size-4 text-muted-foreground" />
                )}
                <span>Toggle {dark ? 'Light' : 'Dark'} Theme</span>
              </Command.Item>
            </Command.Group>

            {documents.length > 0 && (
              <Command.Group
                heading="Documents & Folders"
                className="text-[11px] font-medium text-muted-foreground px-1"
              >
                {documents.map((item) => (
                  <Command.Item
                    key={item.id}
                    value={`${item.content} ${item.id}`}
                    onSelect={() => {
                      if (item.type === 'document') {
                        onSelectRem(item.id)
                        onOpenChange(false)
                      } else if (item.type === 'folder') {
                        if (item.collapsed) {
                          void toggleRemCollapsed(item.id)
                        }
                        const firstDoc = getActiveChildren(allRems, item.id).find(
                          (c) => c.type === 'document',
                        )
                        if (firstDoc) {
                          onSelectRem(firstDoc.id)
                        }
                        onOpenChange(false)
                      }
                    }}
                    className="flex items-center gap-2 rounded-md px-2 py-2 text-sm text-foreground cursor-pointer aria-selected:bg-accent"
                  >
                    {item.type === 'folder' ? (
                      <Folder className="size-4 text-muted-foreground" />
                    ) : (
                      <FileText className="size-4 text-muted-foreground" />
                    )}
                    <span className="truncate">{item.content || 'Untitled'}</span>
                  </Command.Item>
                ))}
              </Command.Group>
            )}

            {bullets.length > 0 && (
              <Command.Group
                heading="Bullets"
                className="text-[11px] font-medium text-muted-foreground px-1"
              >
                {bullets.slice(0, 40).map((bullet) => (
                  <Command.Item
                    key={bullet.id}
                    value={`${bullet.content} ${bullet.id}`}
                    onSelect={() => {
                      onSelectRem(bullet.id)
                      onOpenChange(false)
                    }}
                    className="flex items-center gap-2 rounded-md px-2 py-2 text-sm text-foreground cursor-pointer aria-selected:bg-accent"
                  >
                    <Hash className="size-3.5 text-muted-foreground shrink-0" />
                    <span className="truncate">{bullet.content}</span>
                  </Command.Item>
                ))}
              </Command.Group>
            )}
          </Command.List>
        </Command>
      </div>
    </div>
  )
}
