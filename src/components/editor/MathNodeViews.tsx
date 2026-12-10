import { useCallback, useEffect, useRef, useState } from 'react'
import { NodeViewWrapper, type NodeViewProps } from '@tiptap/react'
import { Check, Sigma, Trash2 } from 'lucide-react'
import { FloatingPortal } from '@/components/FloatingPortal'
import { MathFormula } from '@/components/MathFormula'
import { useFloatingPosition } from '@/lib/useFloatingPosition'
import { cn } from '@/lib/utils'

export function MathInlineView(props: NodeViewProps) {
  const latex = String(props.node.attrs.latex ?? '')
  const display = Boolean(props.node.attrs.display)
  const [editing, setEditing] = useState(() => latex === '')
  const [draft, setDraft] = useState(latex)
  const [draftDisplay, setDraftDisplay] = useState(display)
  const editorContainerRef = useRef<HTMLSpanElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const { floatingRef, style } = useFloatingPosition({
    open: editing,
    anchorRef: editorContainerRef,
    preferredPlacement: 'bottom',
    align: 'start',
    offset: 6,
    margin: 8,
    fallbackWidth: 300,
    fallbackHeight: 190,
  })

  useEffect(() => {
    if (editing) {
      const id = window.setTimeout(() => {
        inputRef.current?.focus()
        inputRef.current?.select()
      }, 0)
      return () => window.clearTimeout(id)
    }
  }, [editing])

  const commit = useCallback(
    (refocusEditor = false) => {
      const trimmed = draft.trim()
      if (!trimmed) {
        props.deleteNode()
        if (refocusEditor) {
          props.editor.commands.focus()
        }
        return
      }
      if (trimmed !== latex || draftDisplay !== display) {
        props.updateAttributes({ latex: trimmed, display: draftDisplay })
      }
      setEditing(false)
      if (refocusEditor) {
        props.editor.commands.focus()
      }
    },
    [draft, draftDisplay, display, latex, props],
  )

  useEffect(() => {
    if (!editing) return
    function handleOutsideDown(e: PointerEvent) {
      const target = e.target as Node
      if (
        !editorContainerRef.current?.contains(target) &&
        !floatingRef.current?.contains(target)
      ) {
        commit(false)
      }
    }
    document.addEventListener('pointerdown', handleOutsideDown)
    return () => document.removeEventListener('pointerdown', handleOutsideDown)
  }, [editing, commit, floatingRef])

  return (
    <NodeViewWrapper
      as="span"
      className="relative inline-flex align-baseline mx-0.5 select-none"
    >
      <span
        ref={editorContainerRef}
        data-math-inline-node=""
        className="relative inline-flex items-baseline"
      >
        <button
          type="button"
          contentEditable={false}
          title={latex ? `${display ? '$$' : '$'}${latex}${display ? '$$' : '$'} — click to edit` : 'Click to enter LaTeX'}
          onMouseDown={(e) => {
            e.preventDefault()
            e.stopPropagation()
          }}
          onClick={(e) => {
            e.preventDefault()
            e.stopPropagation()
            setDraft(latex)
            setDraftDisplay(display)
            setEditing(true)
          }}
          className={cn(
            'inline-flex items-center rounded px-1 py-0.5 transition-colors cursor-pointer hover:bg-accent/70',
            props.selected && 'ring-2 ring-primary/60 bg-primary/10',
            !latex && 'border border-dashed border-border text-xs text-muted-foreground gap-1',
          )}
        >
          {latex ? (
            <MathFormula latex={latex} displayMode={display} compact />
          ) : (
            <>
              <Sigma className="size-3" />
              <span>f(x)</span>
            </>
          )}
        </button>

        {editing && (
          <FloatingPortal>
            <div
              ref={floatingRef}
              style={style}
              data-math-editor=""
              contentEditable={false}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
              className="z-50 w-[min(20rem,calc(100vw-20px))] max-h-[calc(100dvh-24px)] overflow-y-auto rounded-xl border bg-popover p-2.5 text-popover-foreground shadow-2xl space-y-2"
            >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-muted-foreground">
                LaTeX Formula
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  title="Toggle inline ($...$) vs display ($$...$$)"
                  onClick={() => setDraftDisplay((d) => !d)}
                  className={cn(
                    'rounded border px-2 py-1 sm:px-1.5 sm:py-0.5 text-[10px] font-mono cursor-pointer transition-colors',
                    draftDisplay
                      ? 'border-primary bg-primary/15 text-primary'
                      : 'border-border text-muted-foreground hover:bg-accent',
                  )}
                >
                  {draftDisplay ? '$$' : '$'}
                </button>
                <button
                  type="button"
                  title="Delete formula"
                  onClick={() => {
                    props.deleteNode()
                    props.editor.commands.focus()
                  }}
                  className="rounded p-1.5 sm:p-1 text-muted-foreground hover:text-destructive cursor-pointer"
                >
                  <Trash2 className="size-3" />
                </button>
              </div>
            </div>

            <input
              ref={inputRef}
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                e.stopPropagation()
                if (e.key === 'Enter' || e.key === 'Escape') {
                  e.preventDefault()
                  commit(true)
                }
              }}
              placeholder="e.g., \frac{-b \pm \sqrt{b^2 - 4ac}}{2a}"
              className="w-full rounded-md border bg-background px-2.5 py-1.5 font-mono text-base sm:text-xs outline-none focus:ring-2 focus:ring-ring"
            />

            <div className="rounded-md border bg-muted/35 px-2.5 py-2 min-h-9 flex items-center justify-center overflow-x-auto">
              {draft.trim() ? (
                <MathFormula latex={draft} displayMode={draftDisplay} />
              ) : (
                <span className="text-[11px] text-muted-foreground">
                  Preview will appear here
                </span>
              )}
            </div>

            <div className="flex items-center justify-between text-[10px] text-muted-foreground">
              <span>Enter / Esc to save</span>
              <button
                type="button"
                onClick={() => commit(true)}
                className="inline-flex items-center gap-1 rounded-md bg-primary px-2 py-1 text-[11px] font-medium text-primary-foreground hover:opacity-90 cursor-pointer"
              >
                <Check className="size-3" />
                <span>Done</span>
              </button>
            </div>
            </div>
          </FloatingPortal>
        )}
      </span>
    </NodeViewWrapper>
  )
}

export function MathBlockView(props: NodeViewProps) {
  const latex = String(props.node.attrs.latex ?? '')
  const [editing, setEditing] = useState(() => latex === '')
  const [draft, setDraft] = useState(latex)
  const containerRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    if (editing) {
      const id = window.setTimeout(() => {
        textareaRef.current?.focus()
      }, 0)
      return () => window.clearTimeout(id)
    }
  }, [editing])

  const commit = useCallback(
    (refocusEditor = false) => {
      const trimmed = draft.trim()
      if (trimmed !== latex) {
        props.updateAttributes({ latex: trimmed })
      }
      setEditing(false)
      if (refocusEditor) {
        props.editor.commands.focus()
      }
    },
    [draft, latex, props],
  )

  useEffect(() => {
    if (!editing) return
    function handleOutsideDown(e: PointerEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        commit(false)
      }
    }
    document.addEventListener('pointerdown', handleOutsideDown)
    return () => document.removeEventListener('pointerdown', handleOutsideDown)
  }, [editing, commit])

  return (
    <NodeViewWrapper
      contentEditable={false}
      className="my-1.5 select-none"
    >
      <div
        ref={containerRef}
        data-math-block-node=""
        className={cn(
          'rounded-lg border transition-colors',
          editing
            ? 'border-primary/50 bg-card p-3 space-y-2.5'
            : 'border-transparent hover:border-border bg-muted/25 px-3 py-2 cursor-pointer',
          props.selected && !editing && 'ring-2 ring-primary/50',
        )}
      >
        {!editing ? (
          <div
            role="button"
            tabIndex={0}
            onMouseDown={(e) => {
              e.preventDefault()
              e.stopPropagation()
            }}
            onClick={(e) => {
              e.preventDefault()
              e.stopPropagation()
              setDraft(latex)
              setEditing(true)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                setDraft(latex)
                setEditing(true)
              }
            }}
            className="group/math relative min-h-8 flex items-center justify-center overflow-x-auto max-w-full"
          >
            {latex ? (
              <MathFormula latex={latex} displayMode />
            ) : (
              <span className="text-xs text-muted-foreground flex items-center gap-1.5 py-1">
                <Sigma className="size-3.5" />
                <span>Empty math block — click to add LaTeX</span>
              </span>
            )}
            <span className="pointer-events-none absolute right-1 top-0.5 rounded bg-background/80 px-1.5 py-0.5 text-[10px] text-muted-foreground opacity-80 sm:opacity-0 sm:group-hover/math:opacity-100 transition-opacity border">
              Click to edit TeX
            </span>
          </div>
        ) : (
          <div
            data-math-editor=""
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            className="space-y-2"
          >
            <div className="flex items-center justify-between text-[11px] text-muted-foreground">
              <span className="font-medium flex items-center gap-1">
                <Sigma className="size-3.5" />
                Display LaTeX ($$...$$)
              </span>
              <span>Ctrl+Enter / Esc to save</span>
            </div>

            <textarea
              ref={textareaRef}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                e.stopPropagation()
                if (
                  e.key === 'Escape' ||
                  (e.key === 'Enter' && (e.ctrlKey || e.metaKey))
                ) {
                  e.preventDefault()
                  commit(true)
                }
              }}
              rows={3}
              placeholder="e.g., \int_{-\infty}^{\infty} e^{-x^2} \, dx = \sqrt{\pi}"
              className="w-full rounded-md border bg-background px-2.5 py-2 font-mono text-base sm:text-xs outline-none focus:ring-2 focus:ring-ring resize-y"
            />

            <div className="rounded-md border bg-muted/35 px-3 py-2 min-h-10 flex items-center justify-center overflow-x-auto">
              {draft.trim() ? (
                <MathFormula latex={draft} displayMode />
              ) : (
                <span className="text-[11px] text-muted-foreground">
                  Display equation preview
                </span>
              )}
            </div>

            <div className="flex items-center justify-end gap-1.5">
              <button
                type="button"
                onClick={() => commit(true)}
                className="inline-flex items-center gap-1 rounded-md bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground hover:opacity-90 cursor-pointer"
              >
                <Check className="size-3.5" />
                <span>Done</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </NodeViewWrapper>
  )
}
