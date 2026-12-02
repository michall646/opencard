import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { FileText, Hash } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { Rem } from '@/types/domain'

interface BulletTextInputProps {
  remId: string
  content: string
  allRems: Rem[]
  autoFocusCursorEnd?: boolean
  onRegisterRef: (remId: string, el: HTMLTextAreaElement | null) => void
  onFocusBullet: (remId: string) => void
  onBlurBullet: (remId: string) => void
  onCommitContent: (remId: string, nextContent: string) => Promise<void> | void
  onKeyDownBullet: (
    e: React.KeyboardEvent<HTMLTextAreaElement>,
    currentContent: string,
    flushNow: () => Promise<void>,
  ) => void
  onPasteOutline: (
    e: React.ClipboardEvent<HTMLTextAreaElement>,
    currentContent: string,
    flushNow: () => Promise<void>,
  ) => void
}

function getActiveWikiQuery(text: string, cursorPos: number): {
  query: string
  startIndex: number
} | null {
  const before = text.slice(0, cursorPos)
  const openIdx = before.lastIndexOf('[[')
  if (openIdx === -1) return null
  const closeIdx = before.lastIndexOf(']]')
  if (closeIdx > openIdx) return null
  const query = before.slice(openIdx + 2)
  if (query.includes('\n')) return null
  return { query, startIndex: openIdx }
}

export function BulletTextInput({
  remId,
  content,
  allRems,
  autoFocusCursorEnd = false,
  onRegisterRef,
  onFocusBullet,
  onBlurBullet,
  onCommitContent,
  onKeyDownBullet,
  onPasteOutline,
}: BulletTextInputProps) {
  const [draft, setDraft] = useState(content)
  const [cursorPos, setCursorPos] = useState(content.length)
  const [highlightIndex, setHighlightIndex] = useState(0)
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const latestDraftRef = useRef(content)
  const lastCommittedRef = useRef(content)
  const isFocusedRef = useRef(false)
  const timerRef = useRef<number | null>(null)

  useEffect(() => {
    if (!isFocusedRef.current && content !== lastCommittedRef.current) {
      latestDraftRef.current = content
      lastCommittedRef.current = content
      setDraft(content)
    }
  }, [content])

  useLayoutEffect(() => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [draft])

  useEffect(() => {
    const el = textareaRef.current
    if (!el) return
    el.focus()
    if (autoFocusCursorEnd) {
      const len = el.value.length
      el.setSelectionRange(len, len)
      setCursorPos(len)
    }
  }, [remId, autoFocusCursorEnd])

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current)
      }
      if (latestDraftRef.current !== lastCommittedRef.current) {
        lastCommittedRef.current = latestDraftRef.current
        void onCommitContent(remId, latestDraftRef.current)
      }
    }
  }, [remId, onCommitContent])

  async function flushNow() {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current)
      timerRef.current = null
    }
    if (latestDraftRef.current !== lastCommittedRef.current) {
      const toSave = latestDraftRef.current
      lastCommittedRef.current = toSave
      await onCommitContent(remId, toSave)
    }
  }

  const activeWiki = useMemo(
    () => getActiveWikiQuery(draft, cursorPos),
    [draft, cursorPos],
  )

  const linkCandidates = useMemo(() => {
    if (!activeWiki) return []
    const q = activeWiki.query.trim().toLowerCase()
    return allRems
      .filter(
        (r) =>
          r.deletedAt === null &&
          r.id !== remId &&
          (r.type === 'document' || r.type === 'bullet') &&
          r.content.trim().length > 0 &&
          (!q || r.content.toLowerCase().includes(q)),
      )
      .slice(0, 7)
  }, [activeWiki, allRems, remId])

  function insertWikiCompletion(title: string) {
    if (!activeWiki) return
    const before = draft.slice(0, activeWiki.startIndex)
    const after = draft.slice(cursorPos)
    const inserted = `[[${title}]]`
    const next = `${before}${inserted}${after}`
    const nextCursor = before.length + inserted.length

    latestDraftRef.current = next
    setDraft(next)
    setCursorPos(nextCursor)
    setHighlightIndex(0)
    lastCommittedRef.current = next
    void onCommitContent(remId, next)

    window.requestAnimationFrame(() => {
      const el = textareaRef.current
      if (el) {
        el.focus()
        el.setSelectionRange(nextCursor, nextCursor)
      }
    })
  }

  return (
    <div className="relative flex-1 min-w-0">
      <textarea
        ref={(el) => {
          textareaRef.current = el
          onRegisterRef(remId, el)
        }}
        rows={1}
        value={draft}
        placeholder="Type a bullet... (use [[ to link)"
        onFocus={(e) => {
          isFocusedRef.current = true
          setCursorPos(e.currentTarget.selectionStart)
          onFocusBullet(remId)
        }}
        onBlur={() => {
          isFocusedRef.current = false
          void flushNow()
          onBlurBullet(remId)
        }}
        onClick={(e) => setCursorPos(e.currentTarget.selectionStart)}
        onKeyUp={(e) => setCursorPos(e.currentTarget.selectionStart)}
        onChange={(e) => {
          const next = e.target.value
          const pos = e.target.selectionStart
          latestDraftRef.current = next
          setDraft(next)
          setCursorPos(pos)
          setHighlightIndex(0)

          if (timerRef.current !== null) {
            window.clearTimeout(timerRef.current)
          }
          timerRef.current = window.setTimeout(() => {
            timerRef.current = null
            if (latestDraftRef.current !== lastCommittedRef.current) {
              const toSave = latestDraftRef.current
              lastCommittedRef.current = toSave
              void onCommitContent(remId, toSave)
            }
          }, 140)
        }}
        onKeyDown={(e) => {
          if (activeWiki && linkCandidates.length > 0) {
            if (e.key === 'ArrowDown') {
              e.preventDefault()
              setHighlightIndex((i) => (i + 1) % linkCandidates.length)
              return
            }
            if (e.key === 'ArrowUp') {
              e.preventDefault()
              setHighlightIndex(
                (i) => (i - 1 + linkCandidates.length) % linkCandidates.length,
              )
              return
            }
            if (e.key === 'Enter' || e.key === 'Tab') {
              e.preventDefault()
              const chosen = linkCandidates[highlightIndex] ?? linkCandidates[0]
              if (chosen) {
                insertWikiCompletion(chosen.content.trim())
              }
              return
            }
            if (e.key === 'Escape') {
              e.preventDefault()
              setCursorPos(0)
              return
            }
          }
          onKeyDownBullet(e, latestDraftRef.current, flushNow)
        }}
        onPaste={(e) => onPasteOutline(e, latestDraftRef.current, flushNow)}
        className="w-full resize-none overflow-hidden bg-transparent py-1 text-[15px] leading-relaxed outline-none placeholder:text-muted-foreground/40"
      />

      {activeWiki && linkCandidates.length > 0 && (
        <div className="absolute left-0 top-full z-40 mt-1 w-72 max-w-full rounded-lg border bg-popover p-1 text-popover-foreground shadow-lg">
          <div className="px-2 py-1 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
            Link to Rem
          </div>
          {linkCandidates.map((cand, idx) => (
            <button
              key={cand.id}
              type="button"
              onMouseDown={(e) => {
                e.preventDefault()
                insertWikiCompletion(cand.content.trim())
              }}
              className={cn(
                'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors cursor-pointer',
                idx === highlightIndex
                  ? 'bg-accent text-accent-foreground'
                  : 'hover:bg-accent/60',
              )}
            >
              {cand.type === 'document' ? (
                <FileText className="size-3.5 text-muted-foreground shrink-0" />
              ) : (
                <Hash className="size-3.5 text-muted-foreground shrink-0" />
              )}
              <span className="truncate">{cand.content}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
