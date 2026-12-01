import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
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
import { BulletTextInput } from '@/components/BulletTextInput'
import { CardConfigPopover } from '@/components/CardConfigPopover'
import { Button } from '@/components/ui/button'
import {
  createRem,
  indentRem,
  insertOutlinePaste,
  moveRemByOffset,
  outdentRem,
  softDeleteRem,
  toggleRemCollapsed,
  updateRemContent,
} from '@/db/remRepository'
import { parseOutlinePaste } from '@/lib/pasteParser'
import { buildBreadcrumbs, getActiveChildren } from '@/lib/tree'
import { cn } from '@/lib/utils'
import type { Card, Rem } from '@/types/domain'

interface DocumentEditorProps {
  allRems: Rem[]
  allCards: Card[]
  activeRemId: string | null
  onSelectRem: (id: string) => void
  onStudyScope: (remId: string, cram?: boolean) => void
}

function DocumentTitleInput({
  remId,
  content,
}: {
  remId: string
  content: string
}) {
  const [draft, setDraft] = useState(content)
  const latestRef = useRef(content)
  const lastCommittedRef = useRef(content)
  const focusedRef = useRef(false)
  const timerRef = useRef<number | null>(null)

  useEffect(() => {
    if (!focusedRef.current && content !== lastCommittedRef.current) {
      latestRef.current = content
      lastCommittedRef.current = content
      setDraft(content)
    }
  }, [content])

  return (
    <input
      value={draft}
      onFocus={() => {
        focusedRef.current = true
      }}
      onBlur={() => {
        focusedRef.current = false
        if (timerRef.current !== null) {
          window.clearTimeout(timerRef.current)
          timerRef.current = null
        }
        if (latestRef.current !== lastCommittedRef.current) {
          lastCommittedRef.current = latestRef.current
          void updateRemContent(remId, latestRef.current)
        }
      }}
      onChange={(e) => {
        const next = e.target.value
        latestRef.current = next
        setDraft(next)
        if (timerRef.current !== null) {
          window.clearTimeout(timerRef.current)
        }
        timerRef.current = window.setTimeout(() => {
          timerRef.current = null
          if (latestRef.current !== lastCommittedRef.current) {
            lastCommittedRef.current = latestRef.current
            void updateRemContent(remId, latestRef.current)
          }
        }, 160)
      }}
      placeholder="Untitled Document"
      className="flex-1 min-w-0 bg-transparent text-2xl sm:text-3xl font-semibold tracking-tight outline-none placeholder:text-muted-foreground/40"
    />
  )
}

export function DocumentEditor({
  allRems,
  allCards,
  activeRemId,
  onSelectRem,
  onStudyScope,
}: DocumentEditorProps) {
  const [focusedBulletId, setFocusedBulletId] = useState<string | null>(null)
  const [cursorEndTargetId, setCursorEndTargetId] = useState<string | null>(null)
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

  const handleRegisterRef = useCallback(
    (id: string, el: HTMLTextAreaElement | null) => {
      if (el) {
        inputRefs.current.set(id, el)
      } else {
        inputRefs.current.delete(id)
      }
    },
    [],
  )

  const handleFocusBullet = useCallback((id: string) => {
    setFocusedBulletId(id)
  }, [])

  const handleBlurBullet = useCallback((id: string) => {
    setFocusedBulletId((cur) => (cur === id ? null : cur))
    setCursorEndTargetId((cur) => (cur === id ? null : cur))
  }, [])

  const handleCommitContent = useCallback(
    (id: string, nextContent: string) => updateRemContent(id, nextContent),
    [],
  )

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

  function focusBullet(id: string, cursorAtEnd = true) {
    setCursorEndTargetId(cursorAtEnd ? id : null)
    setFocusedBulletId(id)
    window.requestAnimationFrame(() => {
      const el = inputRefs.current.get(id)
      if (el) {
        el.focus()
        if (cursorAtEnd) {
          const len = el.value.length
          el.setSelectionRange(len, len)
        }
      }
    })
  }

  async function handleAddFirstBullet() {
    if (!activeRem) return
    const created = await createRem({
      parentId: activeRem.id,
      type: 'bullet',
      content: '',
    })
    focusBullet(created.id, true)
  }

  async function handleKeyDown(
    e: React.KeyboardEvent<HTMLTextAreaElement>,
    rem: Rem,
    siblings: Rem[],
    index: number,
    currentContent: string,
    flushNow: () => Promise<void>,
  ) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      await flushNow()
      const nextSibling = siblings[index + 1] ?? null
      const created = await createRem({
        parentId: rem.parentId,
        type: 'bullet',
        content: '',
        afterOrderKey: rem.orderKey,
        beforeOrderKey: nextSibling?.orderKey ?? null,
      })
      focusBullet(created.id, true)
      return
    }

    if (e.key === 'Tab') {
      e.preventDefault()
      await flushNow()
      if (e.shiftKey) {
        await outdentRem(rem.id, activeRem?.id ?? null)
      } else {
        await indentRem(rem.id)
      }
      focusBullet(rem.id, false)
      return
    }

    if (e.key === 'Backspace' && currentContent === '') {
      const hasChildren = getActiveChildren(allRems, rem.id).length > 0
      if (hasChildren) return
      if (visibleBulletOrder.length <= 1) return

      e.preventDefault()
      const currentIdx = visibleBulletOrder.indexOf(rem.id)
      const prevId = currentIdx > 0 ? visibleBulletOrder[currentIdx - 1] : null
      await softDeleteRem(rem.id)
      if (prevId) {
        focusBullet(prevId, true)
      }
      return
    }

    if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'c') {
      const el = e.currentTarget
      const start = el.selectionStart
      const end = el.selectionEnd
      if (start !== end) {
        e.preventDefault()
        const selected = currentContent.slice(start, end)
        const updated = `${currentContent.slice(0, start)}{{c1::${selected}}}${currentContent.slice(end)}`
        await updateRemContent(rem.id, updated)
        setFocusedBulletId(null)
        window.requestAnimationFrame(() => focusBullet(rem.id, false))
      }
      return
    }

    if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault()
      await flushNow()
      await moveRemByOffset(rem.id, e.key === 'ArrowUp' ? -1 : 1)
      focusBullet(rem.id, false)
      return
    }

    if (e.key === 'ArrowUp') {
      const el = e.currentTarget
      if (el.selectionStart === 0 && el.selectionEnd === 0) {
        const currentIdx = visibleBulletOrder.indexOf(rem.id)
        if (currentIdx > 0) {
          e.preventDefault()
          await flushNow()
          focusBullet(visibleBulletOrder[currentIdx - 1], true)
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
          await flushNow()
          focusBullet(visibleBulletOrder[currentIdx + 1], true)
        }
      }
    }
  }

  async function handlePasteOutline(
    e: React.ClipboardEvent<HTMLTextAreaElement>,
    rem: Rem,
    _currentContent: string,
    flushNow: () => Promise<void>,
  ) {
    const pasted = e.clipboardData.getData('text/plain')
    if (!pasted || !pasted.includes('\n')) return

    const lines = parseOutlinePaste(pasted)
    if (lines.length <= 1) return

    e.preventDefault()
    await flushNow()
    const lastId = await insertOutlinePaste(rem.id, lines)
    if (lastId) {
      setFocusedBulletId(null)
      window.requestAnimationFrame(() => focusBullet(lastId, true))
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
                  <BulletTextInput
                    remId={rem.id}
                    content={rem.content}
                    autoFocusCursorEnd={cursorEndTargetId === rem.id}
                    onRegisterRef={handleRegisterRef}
                    onFocusBullet={handleFocusBullet}
                    onBlurBullet={handleBlurBullet}
                    onCommitContent={handleCommitContent}
                    onKeyDownBullet={(e, cur, flush) =>
                      void handleKeyDown(e, rem, siblings, idx, cur, flush)
                    }
                    onPasteOutline={(e, cur, flush) =>
                      void handlePasteOutline(e, rem, cur, flush)
                    }
                  />
                ) : (
                  <BulletContent
                    content={rem.content}
                    hasCards={remCards.length > 0}
                    isSuspended={isSuspended}
                    onStartEdit={() => focusBullet(rem.id, false)}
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
                    onStudyThisRem={(id) => onStudyScope(id, true)}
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
            <DocumentTitleInput
              key={activeRem.id}
              remId={activeRem.id}
              content={activeRem.content}
            />
            <Button
              variant="outline"
              size="sm"
              className="shrink-0 gap-1.5"
              onClick={() => onStudyScope(activeRem.id, false)}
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
                focusBullet(focusedBulletId, false),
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
                focusBullet(focusedBulletId, false),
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
              focusBullet(created.id, true)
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
