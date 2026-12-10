import { useEffect, useMemo, useRef, useState } from 'react'
import { Ban, CheckCircle2, Eye, EyeOff, Plus, Scan, Trash2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { setOcclusionGroupsSuspended } from '@/db/cardRepository'
import { updateRemOcclusion } from '@/db/remRepository'
import { clamp01, normalizeOcclusionData } from '@/lib/imageOcclusion'
import { newId } from '@/lib/tree'
import { useResolvedImageSrc } from '@/lib/useResolvedImageSrc'
import { cn } from '@/lib/utils'
import type {
  Card,
  ImageOcclusionData,
  ImageOcclusionMode,
  OcclusionMask,
} from '@/types/domain'

interface ImageOcclusionModalProps {
  remId: string
  imageSrc: string
  imageAlt?: string
  initialOcclusion: ImageOcclusionData | null
  cards?: Card[]
  onClose: () => void
}

type DragInteraction =
  | {
      kind: 'draw'
      startX: number
      startY: number
      curX: number
      curY: number
      groupIndex: number
    }
  | {
      kind: 'move'
      maskId: string
      startX: number
      startY: number
      origMask: OcclusionMask
    }
  | {
      kind: 'resize'
      maskId: string
      handle: 'nw' | 'ne' | 'sw' | 'se'
      startX: number
      startY: number
      origMask: OcclusionMask
    }

export function ImageOcclusionModal({
  remId,
  imageSrc,
  imageAlt = '',
  initialOcclusion,
  cards = [],
  onClose,
}: ImageOcclusionModalProps) {
  const { resolvedUrl, loading } = useResolvedImageSrc(imageSrc)
  const [masks, setMasks] = useState<OcclusionMask[]>(
    () => initialOcclusion?.masks ?? [],
  )
  const [mode, setMode] = useState<ImageOcclusionMode>(
    () => initialOcclusion?.mode ?? 'hide_all_guess_one',
  )
  const [disabledGroups, setDisabledGroups] = useState<Set<number>>(() => {
    const initial = new Set<number>()
    for (const card of cards) {
      if (card.deletedAt === null && card.cardType === 'image_occlusion' && card.suspended) {
        const g = card.clozeIndex ?? card.occlusion?.targetGroupIndex
        if (typeof g === 'number') initial.add(g)
      }
    }
    return initial
  })
  const [selectedMaskId, setSelectedMaskId] = useState<string | null>(
    () => initialOcclusion?.masks[0]?.id ?? null,
  )
  const [activeGroup, setActiveGroup] = useState<number>(() => {
    const first = initialOcclusion?.masks[0]?.groupIndex
    return first ?? 1
  })
  const [drag, setDrag] = useState<DragInteraction | null>(null)
  const [saving, setSaving] = useState(false)
  const stageRef = useRef<HTMLDivElement>(null)

  const selectedMask = useMemo(
    () => masks.find((m) => m.id === selectedMaskId) ?? null,
    [masks, selectedMaskId],
  )

  const maskGroupNumbers = useMemo(() => {
    const nums = new Set<number>()
    for (const m of masks) nums.add(m.groupIndex)
    return [...nums].sort((a, b) => a - b)
  }, [masks])

  const groupNumbers = useMemo(() => {
    const nums = new Set<number>([1, activeGroup, ...maskGroupNumbers])
    return [...nums].sort((a, b) => a - b)
  }, [maskGroupNumbers, activeGroup])

  const cardGroupCount = maskGroupNumbers.length
  const disabledGroupCount = useMemo(
    () => maskGroupNumbers.filter((g) => disabledGroups.has(g)).length,
    [maskGroupNumbers, disabledGroups],
  )
  const activeGroupCount = cardGroupCount - disabledGroupCount
  const allGroupsDisabled =
    cardGroupCount > 0 && disabledGroupCount === cardGroupCount

  function toggleGroupDisabled(groupNum: number) {
    setDisabledGroups((prev) => {
      const next = new Set(prev)
      if (next.has(groupNum)) {
        next.delete(groupNum)
      } else {
        next.add(groupNum)
      }
      return next
    })
  }

  function toggleAllGroupsDisabled() {
    if (cardGroupCount === 0) return
    setDisabledGroups((prev) => {
      if (allGroupsDisabled) {
        const next = new Set(prev)
        for (const g of maskGroupNumbers) next.delete(g)
        return next
      }
      return new Set([...prev, ...maskGroupNumbers])
    })
  }

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null
      const inInput =
        target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA'
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
        return
      }
      if (!inInput && (e.key === 'Delete' || e.key === 'Backspace') && selectedMaskId) {
        e.preventDefault()
        setMasks((prev) => prev.filter((m) => m.id !== selectedMaskId))
        setSelectedMaskId(null)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose, selectedMaskId])

  function getNormCoords(clientX: number, clientY: number): { x: number; y: number } {
    const el = stageRef.current
    if (!el) return { x: 0, y: 0 }
    const rect = el.getBoundingClientRect()
    return {
      x: clamp01((clientX - rect.left) / Math.max(1, rect.width)),
      y: clamp01((clientY - rect.top) / Math.max(1, rect.height)),
    }
  }

  function handlePointerMove(e: React.PointerEvent) {
    if (!drag) return
    const pt = getNormCoords(e.clientX, e.clientY)
    if (drag.kind === 'draw') {
      setDrag({ ...drag, curX: pt.x, curY: pt.y })
      return
    }

    const dx = pt.x - drag.startX
    const dy = pt.y - drag.startY
    const orig = drag.origMask

    if (drag.kind === 'move') {
      const nextX = Math.max(0, Math.min(1 - orig.width, orig.x + dx))
      const nextY = Math.max(0, Math.min(1 - orig.height, orig.y + dy))
      setMasks((prev) =>
        prev.map((m) =>
          m.id === drag.maskId ? { ...m, x: nextX, y: nextY } : m,
        ),
      )
      return
    }

    // Resize handle
    const minSize = 0.02
    let left = orig.x
    let top = orig.y
    let right = orig.x + orig.width
    let bottom = orig.y + orig.height

    if (drag.handle.includes('w')) {
      left = Math.min(right - minSize, clamp01(orig.x + dx))
    }
    if (drag.handle.includes('e')) {
      right = Math.max(left + minSize, clamp01(orig.x + orig.width + dx))
    }
    if (drag.handle.includes('n')) {
      top = Math.min(bottom - minSize, clamp01(orig.y + dy))
    }
    if (drag.handle.includes('s')) {
      bottom = Math.max(top + minSize, clamp01(orig.y + orig.height + dy))
    }

    setMasks((prev) =>
      prev.map((m) =>
        m.id === drag.maskId
          ? {
              ...m,
              x: left,
              y: top,
              width: right - left,
              height: bottom - top,
            }
          : m,
      ),
    )
  }

  function handlePointerUp() {
    if (!drag) return
    if (drag.kind === 'draw') {
      const x = Math.min(drag.startX, drag.curX)
      const y = Math.min(drag.startY, drag.curY)
      const width = Math.abs(drag.curX - drag.startX)
      const height = Math.abs(drag.curY - drag.startY)
      if (width >= 0.015 && height >= 0.015) {
        const created: OcclusionMask = {
          id: newId(),
          groupIndex: drag.groupIndex,
          x,
          y,
          width,
          height,
        }
        setMasks((prev) => [...prev, created])
        setSelectedMaskId(created.id)
      }
    }
    setDrag(null)
  }

  async function handleSave() {
    setSaving(true)
    try {
      const normalized = normalizeOcclusionData({
        imageSrc,
        imageAlt: initialOcclusion?.imageAlt || imageAlt || undefined,
        mode,
        masks,
      })
      await updateRemOcclusion(
        remId,
        normalized.masks.length > 0 ? normalized : null,
      )
      if (normalized.masks.length > 0) {
        const survivingGroups = new Set(
          normalized.masks.map((m) => m.groupIndex),
        )
        const survivingDisabled = [...disabledGroups].filter((g) =>
          survivingGroups.has(g),
        )
        await setOcclusionGroupsSuspended(remId, survivingDisabled)
      }
      onClose()
    } finally {
      setSaving(false)
    }
  }

  const drawRect =
    drag?.kind === 'draw'
      ? {
          x: Math.min(drag.startX, drag.curX),
          y: Math.min(drag.startY, drag.curY),
          width: Math.abs(drag.curX - drag.startX),
          height: Math.abs(drag.curY - drag.startY),
        }
      : null

  return (
    <div
      role="dialog"
      aria-label="Image Occlusion Editor"
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-2 sm:p-6"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-4xl h-[96dvh] sm:h-auto sm:max-h-[90dvh] rounded-xl border bg-popover text-popover-foreground shadow-2xl overflow-hidden flex flex-col"
      >
        {/* Header */}
        <div className="border-b px-3 py-2.5 sm:px-4 sm:py-3 flex items-center justify-between gap-2 sm:gap-3 shrink-0">
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 min-w-0">
            <Scan className="size-4 text-primary shrink-0" />
            <h2 className="text-sm font-semibold truncate">
              Image Occlusion Editor
            </h2>
            <span
              data-occlusion-modal-summary=""
              className="rounded border px-1.5 py-0.5 text-[11px] text-muted-foreground tabular-nums shrink-0"
            >
              {masks.length} {masks.length === 1 ? 'mask' : 'masks'} ·{' '}
              {disabledGroupCount > 0
                ? `${activeGroupCount}/${cardGroupCount} ${cardGroupCount === 1 ? 'group' : 'groups'} active`
                : `${cardGroupCount} ${cardGroupCount === 1 ? 'group' : 'groups'}`}
            </span>
          </div>
          <button
            type="button"
            aria-label="Close occlusion editor"
            onClick={onClose}
            className="rounded p-2 sm:p-1 text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer shrink-0"
          >
            <X className="size-4" />
          </button>
        </div>

        {/* Toolbar */}
        <div className="border-b bg-muted/25 px-3 sm:px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-muted-foreground font-medium">Mode:</span>
            <button
              type="button"
              onClick={() => setMode('hide_all_guess_one')}
              className={cn(
                'inline-flex items-center gap-1 rounded-md border px-2 py-1.5 sm:py-1 transition-colors cursor-pointer',
                mode === 'hide_all_guess_one'
                  ? 'bg-primary text-primary-foreground border-primary'
                  : 'bg-background text-muted-foreground hover:bg-accent',
              )}
            >
              <EyeOff className="size-3" />
              <span>Hide All, Guess One</span>
            </button>
            <button
              type="button"
              onClick={() => setMode('hide_one_guess_one')}
              className={cn(
                'inline-flex items-center gap-1 rounded-md border px-2 py-1.5 sm:py-1 transition-colors cursor-pointer',
                mode === 'hide_one_guess_one'
                  ? 'bg-primary text-primary-foreground border-primary'
                  : 'bg-background text-muted-foreground hover:bg-accent',
              )}
            >
              <Eye className="size-3" />
              <span>Hide One, Guess One</span>
            </button>

            {cardGroupCount > 0 && (
              <button
                type="button"
                data-occlusion-toggle-all=""
                onClick={toggleAllGroupsDisabled}
                className={cn(
                  'inline-flex items-center gap-1 rounded-md border px-2 py-1.5 sm:py-1 transition-colors cursor-pointer',
                  allGroupsDisabled
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20'
                    : 'bg-background text-muted-foreground hover:bg-accent hover:text-foreground',
                )}
              >
                {allGroupsDisabled ? (
                  <>
                    <CheckCircle2 className="size-3" />
                    <span>Enable All</span>
                  </>
                ) : (
                  <>
                    <Ban className="size-3" />
                    <span>Disable All</span>
                  </>
                )}
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-muted-foreground font-medium">
              Groups:
            </span>
            {groupNumbers.map((g) => {
              const isSelectedGroup =
                (selectedMask ? selectedMask.groupIndex : activeGroup) === g
              const isDisabled = disabledGroups.has(g)
              const hasMasksInGroup = maskGroupNumbers.includes(g)
              return (
                <div
                  key={g}
                  className="inline-flex items-center rounded border overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setActiveGroup(g)
                      if (selectedMask) {
                        setMasks((prev) =>
                          prev.map((m) =>
                            m.id === selectedMask.id
                              ? { ...m, groupIndex: g }
                              : m,
                          ),
                        )
                      }
                    }}
                    className={cn(
                      'px-2.5 py-1.5 sm:px-2 sm:py-0.5 font-mono text-[11px] cursor-pointer transition-colors',
                      isDisabled && 'line-through opacity-65',
                      isSelectedGroup
                        ? 'bg-rose-500 text-white'
                        : 'bg-background text-muted-foreground hover:bg-accent',
                    )}
                  >
                    c{g}
                  </button>
                  {hasMasksInGroup && (
                    <button
                      type="button"
                      data-occlusion-toggle-group={g}
                      aria-label={
                        isDisabled
                          ? `Enable occlusion group c${g}`
                          : `Disable occlusion group c${g}`
                      }
                      title={
                        isDisabled
                          ? `Re-enable group c${g}`
                          : `Disable group c${g} (keeps mask)`
                      }
                      onClick={() => toggleGroupDisabled(g)}
                      className={cn(
                        'border-l px-1.5 py-1.5 sm:px-1 sm:py-0.5 cursor-pointer transition-colors',
                        isDisabled
                          ? 'bg-muted text-emerald-600 dark:text-emerald-400 hover:bg-accent'
                          : 'bg-background text-muted-foreground hover:bg-accent hover:text-foreground',
                      )}
                    >
                      {isDisabled ? (
                        <CheckCircle2 className="size-3" />
                      ) : (
                        <Ban className="size-3" />
                      )}
                    </button>
                  )}
                </div>
              )
            })}
            <button
              type="button"
              title="New mask group"
              onClick={() => {
                const next = (groupNumbers[groupNumbers.length - 1] ?? 1) + 1
                setActiveGroup(next)
                if (selectedMask) {
                  setMasks((prev) =>
                    prev.map((m) =>
                      m.id === selectedMask.id ? { ...m, groupIndex: next } : m,
                    ),
                  )
                }
              }}
              className="inline-flex items-center gap-0.5 rounded border px-2 py-1.5 sm:px-1.5 sm:py-0.5 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
            >
              <Plus className="size-3" />
              <span>Group</span>
            </button>
          </div>
        </div>

        {/* Canvas */}
        <div className="flex-1 overflow-auto p-2.5 sm:p-4 flex flex-col items-center justify-center bg-muted/15 min-h-[200px] sm:min-h-[260px]">
          {loading ? (
            <div className="text-xs text-muted-foreground">Loading image...</div>
          ) : !resolvedUrl ? (
            <div className="text-xs text-destructive">
              Could not load image for occlusion.
            </div>
          ) : (
            <div
              ref={stageRef}
              onPointerDown={(e) => {
                if (e.button !== 0) return
                e.preventDefault()
                const pt = getNormCoords(e.clientX, e.clientY)
                setSelectedMaskId(null)
                setDrag({
                  kind: 'draw',
                  startX: pt.x,
                  startY: pt.y,
                  curX: pt.x,
                  curY: pt.y,
                  groupIndex: activeGroup,
                })
              }}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              className="relative inline-block max-w-full select-none touch-none cursor-crosshair rounded-lg overflow-hidden border shadow-sm"
            >
              <img
                src={resolvedUrl}
                alt={imageAlt || 'Diagram to occlude'}
                draggable={false}
                className="block max-h-[45dvh] sm:max-h-[55vh] w-auto max-w-full object-contain pointer-events-none"
              />

              {masks.map((mask) => {
                const selected = mask.id === selectedMaskId
                const isGroupDisabled = disabledGroups.has(mask.groupIndex)
                return (
                  <div
                    key={mask.id}
                    data-occlusion-mask-disabled={
                      isGroupDisabled ? 'true' : 'false'
                    }
                    onPointerDown={(e) => {
                      e.stopPropagation()
                      if (e.button !== 0) return
                      const pt = getNormCoords(e.clientX, e.clientY)
                      setSelectedMaskId(mask.id)
                      setActiveGroup(mask.groupIndex)
                      setDrag({
                        kind: 'move',
                        maskId: mask.id,
                        startX: pt.x,
                        startY: pt.y,
                        origMask: mask,
                      })
                    }}
                    style={{
                      left: `${mask.x * 100}%`,
                      top: `${mask.y * 100}%`,
                      width: `${mask.width * 100}%`,
                      height: `${mask.height * 100}%`,
                    }}
                    className={cn(
                      'absolute rounded-xs flex items-center justify-center cursor-move transition-shadow',
                      isGroupDisabled
                        ? selected
                          ? 'bg-muted-foreground/35 border-2 border-dashed border-white ring-2 ring-primary'
                          : 'bg-muted-foreground/25 border border-dashed border-muted-foreground/75 hover:bg-muted-foreground/35'
                        : selected
                          ? 'bg-rose-500/75 border-2 border-white ring-2 ring-primary'
                          : 'bg-amber-400/80 border border-amber-700/80 hover:bg-amber-400/90',
                    )}
                  >
                    <span
                      className={cn(
                        'rounded bg-black/60 px-1 py-0.5 font-mono text-[10px] font-semibold text-white pointer-events-none',
                        isGroupDisabled && 'line-through opacity-80',
                      )}
                    >
                      c{mask.groupIndex}
                      {mask.label ? ` · ${mask.label}` : ''}
                      {isGroupDisabled ? ' (off)' : ''}
                    </span>

                    {selected &&
                      (['nw', 'ne', 'sw', 'se'] as const).map((handle) => (
                        <div
                          key={handle}
                          onPointerDown={(e) => {
                            e.stopPropagation()
                            const pt = getNormCoords(e.clientX, e.clientY)
                            setDrag({
                              kind: 'resize',
                              maskId: mask.id,
                              handle,
                              startX: pt.x,
                              startY: pt.y,
                              origMask: mask,
                            })
                          }}
                          className={cn(
                            'absolute size-4 sm:size-2.5 rounded-full bg-white border border-primary shadow-xs',
                            handle === 'nw' && '-top-2 -left-2 sm:-top-1 sm:-left-1 cursor-nwse-resize',
                            handle === 'ne' && '-top-2 -right-2 sm:-top-1 sm:-right-1 cursor-nesw-resize',
                            handle === 'sw' && '-bottom-2 -left-2 sm:-bottom-1 sm:-left-1 cursor-nesw-resize',
                            handle === 'se' && '-bottom-2 -right-2 sm:-bottom-1 sm:-right-1 cursor-nwse-resize',
                          )}
                        />
                      ))}
                  </div>
                )
              })}

              {drawRect && (
                <div
                  style={{
                    left: `${drawRect.x * 100}%`,
                    top: `${drawRect.y * 100}%`,
                    width: `${drawRect.width * 100}%`,
                    height: `${drawRect.height * 100}%`,
                  }}
                  className="absolute border-2 border-dashed border-rose-400 bg-rose-500/35 pointer-events-none"
                />
              )}
            </div>
          )}
        </div>

        {/* Selected Mask Inspector + Footer */}
        <div className="border-t px-3 sm:px-4 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:py-3 flex flex-wrap items-center justify-between gap-2.5 sm:gap-3 shrink-0 bg-card/40">
          <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
            {selectedMask ? (
              <>
                <span className="text-xs font-medium text-muted-foreground">
                  Selected (c{selectedMask.groupIndex}):
                </span>
                <input
                  type="text"
                  value={selectedMask.label ?? ''}
                  onChange={(e) => {
                    const val = e.target.value
                    setMasks((prev) =>
                      prev.map((m) =>
                        m.id === selectedMask.id ? { ...m, label: val } : m,
                      ),
                    )
                  }}
                  placeholder="Optional answer label..."
                  className="w-full sm:w-48 rounded-md border bg-background px-2.5 py-1.5 text-base sm:text-xs outline-none focus:ring-2 focus:ring-ring"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-8 sm:h-7 px-2 text-xs text-destructive hover:bg-destructive/10 gap-1"
                  onClick={() => {
                    setMasks((prev) =>
                      prev.filter((m) => m.id !== selectedMask.id),
                    )
                    setSelectedMaskId(null)
                  }}
                >
                  <Trash2 className="size-3.5" />
                  <span>Delete Mask</span>
                </Button>
              </>
            ) : (
              <span className="text-xs text-muted-foreground">
                Drag on the image to draw a mask. Click any mask to move,
                resize, group, or label it.
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0 ml-auto">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-9 sm:h-8"
              onClick={onClose}
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              className="h-9 sm:h-8"
              disabled={saving}
              onClick={() => void handleSave()}
            >
              {saving ? 'Saving...' : 'Save Cards'}
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}
