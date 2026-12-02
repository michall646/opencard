import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowUpRight,
  Ban,
  BookOpen,
  ChevronDown,
  ChevronRight,
  CornerDownRight,
  Download,
  FileText,
  Hash,
  IndentDecrease,
  IndentIncrease,
  Layers,
  Link2,
  Plus,
  Trash2,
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
  openOrCreateDocumentByTitle,
  outdentRem,
  softDeleteRem,
  toggleRemCollapsed,
  updateRemContent,
} from '@/db/remRepository'
import {
  exportRemTreeToMarkdown,
  exportWorkspaceToJson,
  exportWorkspaceToMarkdown,
  triggerFileDownload,
} from '@/lib/exportWorkspace'
import { parseOutlinePaste } from '@/lib/pasteParser'
import { findBacklinks } from '@/lib/referenceParser'
import { t } from '@/lib/i18n'
import type { AppSettings } from '@/lib/settingsStore'
import { buildBreadcrumbs, getActiveChildren } from '@/lib/tree'
import { cn } from '@/lib/utils'
import type { Card, ExamPlan, Rem } from '@/types/domain'

interface DocumentEditorProps {
  allRems: Rem[]
  allCards: Card[]
  examPlans: ExamPlan[]
  settings: AppSettings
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
  examPlans,
  settings,
  activeRemId,
  onSelectRem,
  onStudyScope,
}: DocumentEditorProps) {
  const [focusedBulletId, setFocusedBulletId] = useState<string | null>(null)
  const [cursorEndTargetId, setCursorEndTargetId] = useState<string | null>(null)
  const [configRemId, setConfigRemId] = useState<string | null>(null)
  const [portalPickerOpen, setPortalPickerOpen] = useState(false)
  const [portalSearch, setPortalSearch] = useState('')
  const [exportMenuOpen, setExportMenuOpen] = useState(false)
  const inputRefs = useRef<Map<string, HTMLTextAreaElement>>(new Map())

  const remById = useMemo(
    () => new Map(allRems.map((r) => [r.id, r])),
    [allRems],
  )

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

  const backlinks = useMemo(
    () => (activeRem ? findBacklinks(allRems, activeRem) : []),
    [allRems, activeRem],
  )

  const portalCandidates = useMemo(() => {
    const q = portalSearch.trim().toLowerCase()
    return allRems
      .filter(
        (r) =>
          r.deletedAt === null &&
          r.id !== activeRemId &&
          (r.type === 'document' || r.type === 'bullet') &&
          r.content.trim().length > 0 &&
          (!q || r.content.toLowerCase().includes(q)),
      )
      .slice(0, 12)
  }, [allRems, activeRemId, portalSearch])

  const visibleBulletOrder = useMemo(() => {
    const order: string[] = []
    function walk(parentId: string) {
      const children = getActiveChildren(allRems, parentId).filter(
        (r) => r.type === 'bullet' || r.type === 'portal',
      )
      for (const child of children) {
        if (child.type === 'bullet') {
          order.push(child.id)
          if (!child.collapsed) {
            walk(child.id)
          }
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

  async function handleInsertPortal(targetRem: Rem) {
    if (!activeRem) return
    await createRem({
      parentId: activeRem.id,
      type: 'portal',
      content: '',
      portalTargetId: targetRem.id,
    })
    setPortalPickerOpen(false)
    setPortalSearch('')
  }

  async function handleOpenReference(title: string) {
    const id = await openOrCreateDocumentByTitle(title)
    onSelectRem(id)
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

  function renderBullets(
    parentId: string,
    depth = 0,
    visitedPortals: Set<string> = new Set(),
  ) {
    const siblings = getActiveChildren(allRems, parentId).filter(
      (r) => r.type === 'bullet' || r.type === 'portal',
    )
    if (siblings.length === 0) return null

    return (
      <div className={cn(depth > 0 && 'ml-5 pl-3 border-l border-border/60')}>
        {siblings.map((rem, idx) => {
          if (rem.type === 'portal') {
            const target = rem.portalTargetId
              ? remById.get(rem.portalTargetId) ?? null
              : null
            if (!target || target.deletedAt !== null) {
              return (
                <div
                  key={rem.id}
                  className="my-2 rounded-lg border border-dashed px-3 py-2 flex items-center justify-between text-xs text-muted-foreground"
                >
                  <span>Portal target deleted</span>
                  <button
                    type="button"
                    onClick={() => void softDeleteRem(rem.id)}
                    className="hover:text-destructive"
                  >
                    Remove
                  </button>
                </div>
              )
            }

            const isCycle = visitedPortals.has(target.id)
            const nextVisited = new Set(visitedPortals).add(target.id)

            return (
              <div
                key={rem.id}
                className="my-2 rounded-lg border border-sky-500/30 bg-sky-500/5 p-3 space-y-2"
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => onSelectRem(target.id)}
                    className="inline-flex items-center gap-1.5 font-medium text-sky-400 hover:underline cursor-pointer truncate"
                  >
                    <Link2 className="size-3.5 shrink-0" />
                    <span className="truncate">
                      Portal · {target.content || 'Untitled'}
                    </span>
                    <ArrowUpRight className="size-3 shrink-0" />
                  </button>
                  <button
                    type="button"
                    title="Remove portal"
                    onClick={() => void softDeleteRem(rem.id)}
                    className="p-1 rounded text-muted-foreground hover:text-destructive cursor-pointer"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>

                {isCycle ? (
                  <p className="text-xs text-muted-foreground italic">
                    Nested portal cycle hidden
                  </p>
                ) : (
                  <div>{renderBullets(target.id, 0, nextVisited)}</div>
                )}
              </div>
            )
          }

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
                    allRems={allRems}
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
                    onOpenReference={(title) => void handleOpenReference(title)}
                  />
                )}

                {settings.appearance.showInlineCardBadges && remCards.length > 0 && (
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

              {!rem.collapsed && renderBullets(rem.id, depth + 1, visitedPortals)}
            </div>
          )
        })}
      </div>
    )
  }

  const fontClass =
    settings.appearance.font === 'serif'
      ? 'font-serif'
      : settings.appearance.font === 'mono'
        ? 'font-mono'
        : 'font-sans'

  const densityClass =
    settings.appearance.density === 'compact'
      ? 'text-sm'
      : settings.appearance.density === 'large'
        ? 'text-[17px]'
        : ''

  return (
    <div className={cn('flex-1 flex flex-col min-h-0', fontClass, densityClass)}>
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

          <div className="flex flex-wrap items-start justify-between gap-3">
            <DocumentTitleInput
              key={activeRem.id}
              remId={activeRem.id}
              content={activeRem.content}
            />
            <div className="flex items-center gap-1.5 shrink-0 relative">
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5"
                title="Embed another Rem as a live Portal"
                onClick={() => {
                  setExportMenuOpen(false)
                  setPortalPickerOpen((prev) => !prev)
                }}
              >
                <Link2 className="size-3.5" />
                <span className="hidden sm:inline">{t(settings.language, 'editor.portal')}</span>
              </Button>

              <Button
                variant="outline"
                size="sm"
                className="gap-1.5"
                title="Export Markdown or JSON"
                onClick={() => {
                  setPortalPickerOpen(false)
                  setExportMenuOpen((prev) => !prev)
                }}
              >
                <Download className="size-3.5" />
                <span className="hidden sm:inline">{t(settings.language, 'editor.export')}</span>
              </Button>

              <Button
                variant="outline"
                size="sm"
                className="gap-1.5"
                onClick={() => onStudyScope(activeRem.id, false)}
              >
                <BookOpen className="size-3.5" />
                <span>{t(settings.language, 'editor.study')}</span>
              </Button>

              {portalPickerOpen && (
                <div className="absolute right-0 top-full mt-2 w-72 rounded-lg border bg-popover p-2 text-popover-foreground shadow-xl z-40 space-y-2">
                  <input
                    autoFocus
                    value={portalSearch}
                    onChange={(e) => setPortalSearch(e.target.value)}
                    placeholder="Search doc or bullet to embed..."
                    className="w-full rounded border bg-background px-2.5 py-1.5 text-xs outline-none focus:ring-1 focus:ring-ring"
                  />
                  <div className="max-h-48 overflow-y-auto space-y-0.5">
                    {portalCandidates.length === 0 ? (
                      <p className="py-3 text-center text-xs text-muted-foreground">
                        No matching items
                      </p>
                    ) : (
                      portalCandidates.map((cand) => (
                        <button
                          key={cand.id}
                          type="button"
                          onClick={() => void handleInsertPortal(cand)}
                          className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs hover:bg-accent cursor-pointer"
                        >
                          {cand.type === 'document' ? (
                            <FileText className="size-3.5 text-muted-foreground shrink-0" />
                          ) : (
                            <Hash className="size-3.5 text-muted-foreground shrink-0" />
                          )}
                          <span className="truncate">{cand.content}</span>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}

              {exportMenuOpen && (
                <div className="absolute right-0 top-full mt-2 w-56 rounded-lg border bg-popover p-1.5 text-popover-foreground shadow-xl z-40 space-y-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      const md = exportRemTreeToMarkdown(allRems, activeRem)
                      const slug =
                        activeRem.content
                          .trim()
                          .toLowerCase()
                          .replace(/[^a-z0-9]+/g, '-') || 'document'
                      triggerFileDownload(`${slug}.md`, md, 'text/markdown;charset=utf-8')
                      setExportMenuOpen(false)
                    }}
                    className="w-full rounded px-2.5 py-1.5 text-left text-xs hover:bg-accent cursor-pointer"
                  >
                    Export Current Doc (.md)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const md = exportWorkspaceToMarkdown(allRems)
                      triggerFileDownload(
                        'opencard-workspace.md',
                        md,
                        'text/markdown;charset=utf-8',
                      )
                      setExportMenuOpen(false)
                    }}
                    className="w-full rounded px-2.5 py-1.5 text-left text-xs hover:bg-accent cursor-pointer"
                  >
                    Export All Docs (.md)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const json = exportWorkspaceToJson({
                        rems: allRems,
                        cards: allCards,
                        examPlans,
                      })
                      triggerFileDownload(
                        'opencard-backup.json',
                        json,
                        'application/json;charset=utf-8',
                      )
                      setExportMenuOpen(false)
                    }}
                    className="w-full rounded px-2.5 py-1.5 text-left text-xs hover:bg-accent cursor-pointer"
                  >
                    Export Full Backup (.json)
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="space-y-1">
            {rootBullets.length === 0 ? (
              <button
                type="button"
                onClick={() => void handleAddFirstBullet()}
                className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground py-2"
              >
                <Plus className="size-4" />
                <span>{t(settings.language, 'editor.addBullet')}</span>
              </button>
            ) : (
              renderBullets(activeRem.id)
            )}
          </div>

          {/* Backlinks / References */}
          {backlinks.length > 0 && (
            <div className="mt-10 border-t pt-5 space-y-2.5">
              <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                References ({backlinks.length})
              </div>
              <div className="space-y-1.5">
                {backlinks.map((refRem) => {
                  const trail = buildBreadcrumbs(allRems, refRem.id)
                  const parentLabel = trail
                    .slice(0, -1)
                    .map((t) => t.content || 'Untitled')
                    .join(' / ')
                  return (
                    <button
                      key={refRem.id}
                      type="button"
                      onClick={() => onSelectRem(refRem.id)}
                      className="w-full rounded-lg border bg-card/50 px-3 py-2 text-left hover:bg-accent/60 transition-colors cursor-pointer space-y-0.5"
                    >
                      {parentLabel && (
                        <div className="text-[11px] text-muted-foreground truncate">
                          {parentLabel}
                        </div>
                      )}
                      <div className="text-sm truncate">{refRem.content}</div>
                    </button>
                  )
                })}
              </div>
            </div>
          )}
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
