import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Ban,
  BookOpen,
  ChevronDown,
  ChevronRight,
  CornerDownRight,
  IndentDecrease,
  IndentIncrease,
  Layers,
  Plus,
  ZoomIn,
} from 'lucide-react'
import { BulletContent } from '@/components/BulletContent'
import { CardConfigPopover } from '@/components/CardConfigPopover'
import { Button } from '@/components/ui/button'
import {
  createRem,
  indentRem,
  moveRemByOffset,
  outdentRem,
  softDeleteRem,
  toggleRemCollapsed,
  updateRemContent,
} from '@/db/remRepository'
import { buildBreadcrumbs, getActiveChildren } from '@/lib/tree'
import { cn } from '@/lib/utils'
import type { Card, Rem } from '@/types/domain'

interface DocumentEditorProps {
  allRems: Rem[]
  allCards: Card[]
  activeRemId: string | null
  onSelectRem: (id: string) => void
  onStudyScope: (remId: string) => void
}

export function DocumentEditor({
  allRems,
  allCards,
  activeRemId,
  onSelectRem,
  onStudyScope,
}: DocumentEditorProps) {
  const [focusedBulletId, setFocusedBulletId] = useState<string | null>(null)
  const [pendingFocusId, setPendingFocusId] = useState<string | null>(null)
  const [configRemId, setConfigRemId] = useState<string | null>(null)
  const inputRefs = useRef<Map<string, HTMLTextAreaElement>>(new Map())

  const cardsByRem = useMemo(() => {
    const map = new Map<string, Card[]>()
    for (const card of allCards) {
      if (card.deletedAt !== null) continue
      const list = map.get(card.remId) ?? []
      list.push(card)
      map.set(card.remId, list)
    }
    return map
  }, [allCards])

  const activeRem = useMemo(
    () => allRems.find((r) => r.id === activeRemId && r.deletedAt === null) ?? null,
    [allRems, activeRemId],
  )

  const breadcrumbs = useMemo(
    () => buildBreadcrumbs(allRems, activeRemId),
    [allRems, activeRemId],
  )

  const visibleBulletOrder = useMemo(() => {
    const order: string[] = []
    function walk(parentId: string) {
      const children = getActiveChildren(allRems, parentId).filter(
        (r) => r.type === 'bullet' || r.type === 'portal',
      )
      for (const child of children) {
        order.push(child.id)
        if (!child.collapsed) {
          walk(child.id)
        }
      }
    }
    if (activeRem) walk(activeRem.id)
    return order
  }, [allRems, activeRem])

  useEffect(() => {
    if (!pendingFocusId) return
    const el = inputRefs.current.get(pendingFocusId)
    if (el) {
      el.focus()
      const len = el.value.length
      el.setSelectionRange(len, len)
      setPendingFocusId(null)
    }
  }, [pendingFocusId, focusedBulletId, allRems])

  if (!activeRem) {
    return (
      <div className="flex-1 flex items-center justify-center p-8 text-center text-muted-foreground">
        <div className="space-y-2 max-w-sm">
          <p className="text-sm font-medium text-foreground">No document selected</p>
          <p className="text-xs">
            Pick a document from the sidebar, open Today&apos;s Note, or press{' '}
            <kbd className="rounded border px-1.5 py-0.5 text-[10px]">Ctrl+K</kbd>.
          </p>
        </div>
      </div>
    )
  }

  const rootBullets = getActiveChildren(allRems, activeRem.id).filter(
    (r) => r.type === 'bullet' || r.type === 'portal',
  )

  async function handleAddFirstBullet() {
    if (!activeRem) return
    const created = await createRem({
      parentId: activeRem.id,
      type: 'bullet',
      content: '',
    })
    setPendingFocusId(created.id)
  }

  async function handleKeyDown(
    e: React.KeyboardEvent<HTMLTextAreaElement>,
    rem: Rem,
    siblings: Rem[],
    index: number,
  ) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      const nextSibling = siblings[index + 1] ?? null
      const created = await createRem({
        parentId: rem.parentId,
        type: 'bullet',
        content: '',
        afterOrderKey: rem.orderKey,
        beforeOrderKey: nextSibling?.orderKey ?? null,
      })
      setFocusedBulletId(created.id)
      setPendingFocusId(created.id)
      return
    }

    if (e.key === 'Tab') {
      e.preventDefault()
      if (e.shiftKey) {
        await outdentRem(rem.id, activeRem?.id ?? null)
      } else {
        await indentRem(rem.id)
      }
      setPendingFocusId(rem.id)
      return
    }

    if (e.key === 'Backspace' && rem.content === '') {
      const hasChildren = getActiveChildren(allRems, rem.id).length > 0
      if (hasChildren) return
      if (visibleBulletOrder.length <= 1) return

      e.preventDefault()
      const currentIdx = visibleBulletOrder.indexOf(rem.id)
      const prevId = currentIdx > 0 ? visibleBulletOrder[currentIdx - 1] : null
      await softDeleteRem(rem.id)
      if (prevId) {
        setFocusedBulletId(prevId)
        setPendingFocusId(prevId)
      }
      return
    }

    if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'c') {
      const el = e.currentTarget
      const start = el.selectionStart
      const end = el.selectionEnd
      if (start !== end) {
        e.preventDefault()
        const selected = rem.content.slice(start, end)
        const updated = `${rem.content.slice(0, start)}{{c1::${selected}}}${rem.content.slice(end)}`
        void updateRemContent(rem.id, updated)
      }
      return
    }

    if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault()
      await moveRemByOffset(rem.id, e.key === 'ArrowUp' ? -1 : 1)
      setPendingFocusId(rem.id)
      return
    }

    if (e.key === 'ArrowUp') {
      const el = e.currentTarget
      if (el.selectionStart === 0 && el.selectionEnd === 0) {
        const currentIdx = visibleBulletOrder.indexOf(rem.id)
        if (currentIdx > 0) {
          e.preventDefault()
          const targetId = visibleBulletOrder[currentIdx - 1]
          setFocusedBulletId(targetId)
          setPendingFocusId(targetId)
        }
      }
      return
    }

    if (e.key === 'ArrowDown') {
      const el = e.currentTarget
      if (el.selectionStart === el.value.length) {
        const currentIdx = visibleBulletOrder.indexOf(rem.id)
        if (currentIdx >= 0 && currentIdx + 1 < visibleBulletOrder.length) {
          e.preventDefault()
          const targetId = visibleBulletOrder[currentIdx + 1]
          setFocusedBulletId(targetId)
          setPendingFocusId(targetId)
        }
      }
    }
  }

  function renderBullets(parentId: string, depth = 0) {
    const siblings = getActiveChildren(allRems, parentId).filter(
      (r) => r.type === 'bullet' || r.type === 'portal',
    )
    if (siblings.length === 0) return null

    return (
      <div className={cn(depth > 0 && 'ml-5 pl-3 border-l border-border/60')}>
        {siblings.map((rem, idx) => {
          const children = getActiveChildren(allRems, rem.id).filter(
            (r) => r.type === 'bullet' || r.type === 'portal',
          )
          const hasChildren = children.length > 0
          const remCards = cardsByRem.get(rem.id) ?? []
          const isEditingThis = focusedBulletId === rem.id
          const isSuspended =
            remCards.length > 0 && remCards.every((c) => c.suspended)

          return (
            <div key={rem.id} className="py-0.5 relative">
              <div className="group flex items-start gap-1.5">
                <button
                  type="button"
                  aria-label={rem.collapsed ? 'Expand' : 'Collapse'}
                  onClick={() => hasChildren && void toggleRemCollapsed(rem.id)}
                  className={cn(
                    'mt-1.5 size-4 flex items-center justify-center rounded text-muted-foreground shrink-0',
                    hasChildren
                      ? 'hover:bg-accent hover:text-foreground cursor-pointer'
                      : 'opacity-0 pointer-events-none',
                  )}
                >
                  {rem.collapsed ? (
                    <ChevronRight className="size-3.5" />
                  ) : (
                    <ChevronDown className="size-3.5" />
                  )}
                </button>

                <button
                  type="button"
                  title="Zoom into bullet"
                  onClick={() => onSelectRem(rem.id)}
                  className="mt-2 size-4 flex items-center justify-center shrink-0 rounded-full hover:bg-accent transition-colors"
                >
                  <span
                    className={cn(
                      'size-1.5 rounded-full bg-foreground/70 transition-transform group-hover:scale-125',
                      hasChildren && rem.collapsed && 'ring-2 ring-muted-foreground/50',
                    )}
                  />
                </button>

                {isEditingThis ? (
                  <textarea
                    ref={(el) => {
                      if (el) {
                        inputRefs.current.set(rem.id, el)
                        el.style.height = 'auto'
                        el.style.height = `${el.scrollHeight}px`
                      } else {
                        inputRefs.current.delete(rem.id)
                      }
                    }}
                    rows={1}
                    value={rem.content}
                    placeholder="Type a bullet..."
                    onFocus={() => setFocusedBulletId(rem.id)}
                    onBlur={() =>
                      setFocusedBulletId((cur) => (cur === rem.id ? null : cur))
                    }
                    onChange={(e) => {
                      e.target.style.height = 'auto'
                      e.target.style.height = `${e.target.scrollHeight}px`
                      void updateRemContent(rem.id, e.target.value)
                    }}
                    onKeyDown={(e) => void handleKeyDown(e, rem, siblings, idx)}
                    className="flex-1 resize-none overflow-hidden bg-transparent py-1 text-[15px] leading-relaxed outline-none placeholder:text-muted-foreground/40"
                  />
                ) : (
                  <BulletContent
                    content={rem.content}
                    hasCards={remCards.length > 0}
                    isSuspended={isSuspended}
                    onStartEdit={() => {
                      setFocusedBulletId(rem.id)
                      setPendingFocusId(rem.id)
                    }}
                    onOpenConfig={() =>
                      setConfigRemId((cur) => (cur === rem.id ? null : rem.id))
                    }
                  />
                )}

                {remCards.length > 0 && (
                  <button
                    type="button"
                    title={
                      isSuspended
                        ? 'Card disabled — click to configure'
                        : 'Configure flashcard'
                    }
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() =>
                      setConfigRemId((cur) => (cur === rem.id ? null : rem.id))
                    }
                    className={cn(
                      'mt-1.5 inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] shrink-0 transition-colors cursor-pointer',
                      isSuspended
                        ? 'text-muted-foreground/60 border-border/50 hover:bg-accent'
                        : 'text-muted-foreground hover:text-foreground hover:bg-accent',
                    )}
                  >
                    {isSuspended ? (
                      <Ban className="size-2.5" />
                    ) : (
                      <Layers className="size-2.5" />
                    )}
                    <span>{remCards.length}</span>
                  </button>
                )}
              </div>

              {configRemId === rem.id && (
                <div className="ml-11">
                  <CardConfigPopover
                    rem={rem}
                    cards={remCards}
                    onClose={() => setConfigRemId(null)}
                    onStudyThisRem={onStudyScope}
                  />
                </div>
              )}

              {!rem.collapsed && renderBullets(rem.id, depth + 1)}
            </div>
          )
        })}
      </div>
    )
  }

  return (
    <div className="flex-1 flex flex-col min-h-0">
      <div className="flex-1 overflow-y-auto px-4 sm:px-10 py-6 pb-24">
        <div className="max-w-3xl mx-auto space-y-5">
          {breadcrumbs.length > 1 && (
            <nav className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
              {breadcrumbs.map((crumb, index) => {
                const isLast = index === breadcrumbs.length - 1
                return (
                  <span key={crumb.id} className="flex items-center gap-1">
                    {index > 0 && <span>/</span>}
                    <button
                      type="button"
                      disabled={isLast || crumb.type === 'folder'}
                      onClick={() => onSelectRem(crumb.id)}
                      className={cn(
                        'rounded px-1 py-0.5 transition-colors',
                        isLast
                          ? 'text-foreground font-medium'
                          : crumb.type !== 'folder'
                            ? 'hover:bg-accent hover:text-foreground cursor-pointer'
                            : 'cursor-default',
                      )}
                    >
                      {crumb.content || 'Untitled'}
                    </button>
                  </span>
                )
              })}
            </nav>
          )}

          <div className="flex items-start justify-between gap-3">
            <input
              value={activeRem.content}
              onChange={(e) => void updateRemContent(activeRem.id, e.target.value)}
              placeholder="Untitled Document"
              className="flex-1 min-w-0 bg-transparent text-2xl sm:text-3xl font-semibold tracking-tight outline-none placeholder:text-muted-foreground/40"
            />
            <Button
              variant="outline"
              size="sm"
              className="shrink-0 gap-1.5"
              onClick={() => onStudyScope(activeRem.id)}
            >
              <BookOpen className="size-3.5" />
              <span>Study</span>
            </Button>
          </div>

          <div className="space-y-1">
            {rootBullets.length === 0 ? (
              <button
                type="button"
                onClick={() => void handleAddFirstBullet()}
                className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground py-2"
              >
                <Plus className="size-4" />
                <span>Add a bullet</span>
              </button>
            ) : (
              renderBullets(activeRem.id)
            )}
          </div>
        </div>
      </div>

      {/* Mobile PWA keyboard accessory toolbar */}
      {focusedBulletId && (
        <div className="sm:hidden sticky bottom-0 border-t bg-card/95 backdrop-blur px-3 py-2 flex items-center justify-around gap-1">
          <Button
            variant="ghost"
            size="sm"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              void outdentRem(focusedBulletId, activeRem.id).then(() =>
                setPendingFocusId(focusedBulletId),
              )
            }}
          >
            <IndentDecrease className="size-4" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              void indentRem(focusedBulletId).then(() =>
                setPendingFocusId(focusedBulletId),
              )
            }}
          >
            <IndentIncrease className="size-4" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onMouseDown={(e) => e.preventDefault()}
            onClick={async () => {
              const rem = allRems.find((r) => r.id === focusedBulletId)
              if (!rem) return
              const created = await createRem({
                parentId: rem.parentId,
                type: 'bullet',
                content: '',
                afterOrderKey: rem.orderKey,
              })
              setPendingFocusId(created.id)
            }}
          >
            <CornerDownRight className="size-4" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onSelectRem(focusedBulletId)}
          >
            <ZoomIn className="size-4" />
          </Button>
        </div>
      )}
    </div>
  )
}
