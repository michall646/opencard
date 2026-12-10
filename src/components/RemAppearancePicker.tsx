import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { createPortal } from 'react-dom'
import { Check, RotateCcw, Search, X } from 'lucide-react'
import {
  REM_COLOR_OPTIONS,
  REM_ICON_CATEGORIES,
  filterRemIcons,
  getRemColorConfig,
} from '@/lib/remAppearance'
import { getVisualViewportRect } from '@/lib/floatingPosition'
import { cn } from '@/lib/utils'
import type { Rem, RemColor } from '@/types/domain'

interface RemAppearancePickerProps {
  open: boolean
  anchorEl: HTMLElement | null
  rem: Pick<Rem, 'id' | 'type' | 'icon' | 'iconColor'>
  onSelect: (patch: { icon?: string | null; iconColor?: RemColor | null }) => void
  onClose: () => void
}

const VIEWPORT_MARGIN = 8
const ANCHOR_GAP = 6

export function RemAppearancePicker({
  open,
  anchorEl,
  rem,
  onSelect,
  onClose,
}: RemAppearancePickerProps) {
  const popoverRef = useRef<HTMLDivElement>(null)
  const [iconQuery, setIconQuery] = useState('')
  const [pos, setPos] = useState<{
    top: number
    left: number
    maxHeight: number
    ready: boolean
  }>({
    top: 0,
    left: 0,
    maxHeight: 420,
    ready: false,
  })

  const isFolder = rem.type === 'folder'
  const activeColor = rem.iconColor ?? null
  const activeIcon = isFolder ? null : (rem.icon ?? null)
  const hasCustomAppearance = Boolean(activeColor || activeIcon)
  const activeColorCfg = getRemColorConfig(activeColor)

  const filteredIcons = useMemo(
    () => (isFolder ? [] : filterRemIcons(iconQuery)),
    [isFolder, iconQuery],
  )

  const iconsByCategory = useMemo(() => {
    if (isFolder) return []
    return REM_ICON_CATEGORIES.map((category) => ({
      category,
      items: filteredIcons.filter((item) => item.category === category),
    })).filter((group) => group.items.length > 0)
  }, [isFolder, filteredIcons])

  const updatePosition = useCallback(() => {
    if (!open || !anchorEl || !popoverRef.current) return
    const anchorRect = anchorEl.getBoundingClientRect()
    const popRect = popoverRef.current.getBoundingClientRect()
    const vv = getVisualViewportRect()
    const vw = vv.width
    const vh = vv.height

    const popWidth = Math.min(popRect.width || (isFolder ? 256 : 312), vw - VIEWPORT_MARGIN * 2)
    const spaceBelow = vv.top + vh - anchorRect.bottom - ANCHOR_GAP - VIEWPORT_MARGIN
    const spaceAbove = anchorRect.top - ANCHOR_GAP - (vv.top + VIEWPORT_MARGIN)
    const naturalHeight = popRect.height || (isFolder ? 140 : 380)

    const placeAbove =
      spaceBelow < naturalHeight && spaceAbove > spaceBelow

    const availableHeight = placeAbove ? spaceAbove : spaceBelow
    const maxHeight = Math.max(180, Math.floor(availableHeight))
    const renderedHeight = Math.min(naturalHeight, maxHeight)

    let top = placeAbove
      ? anchorRect.top - ANCHOR_GAP - renderedHeight
      : anchorRect.bottom + ANCHOR_GAP

    top = Math.max(
      vv.top + VIEWPORT_MARGIN,
      Math.min(top, vv.top + vh - VIEWPORT_MARGIN - renderedHeight),
    )

    const left = Math.max(
      vv.left + VIEWPORT_MARGIN,
      Math.min(anchorRect.left, vv.left + vw - VIEWPORT_MARGIN - popWidth),
    )

    setPos({
      top: Math.round(top),
      left: Math.round(left),
      maxHeight,
      ready: true,
    })
  }, [open, anchorEl, isFolder])

  useLayoutEffect(() => {
    if (!open) return
    updatePosition()
    const raf = window.requestAnimationFrame(updatePosition)
    const vv = window.visualViewport
    window.addEventListener('resize', updatePosition)
    window.addEventListener('scroll', updatePosition, true)
    vv?.addEventListener('resize', updatePosition)
    vv?.addEventListener('scroll', updatePosition)
    return () => {
      window.cancelAnimationFrame(raf)
      window.removeEventListener('resize', updatePosition)
      window.removeEventListener('scroll', updatePosition, true)
      vv?.removeEventListener('resize', updatePosition)
      vv?.removeEventListener('scroll', updatePosition)
    }
  }, [open, updatePosition, iconQuery, isFolder])

  useEffect(() => {
    if (!open) return
    function handlePointerDown(e: MouseEvent | PointerEvent) {
      const target = e.target as Node | null
      if (!target) return
      if (popoverRef.current?.contains(target)) return
      if (anchorEl?.contains(target)) return
      onClose()
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        onClose()
      }
    }
    document.addEventListener('pointerdown', handlePointerDown, true)
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true)
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [open, anchorEl, onClose])

  if (!open || !anchorEl || typeof document === 'undefined') return null

  return createPortal(
    <div
      ref={popoverRef}
      role="dialog"
      aria-label={isFolder ? 'Folder color picker' : 'Document icon and color picker'}
      data-testid="rem-appearance-picker"
      style={{
        top: pos.top,
        left: pos.left,
        maxHeight: pos.maxHeight,
        visibility: pos.ready ? 'visible' : 'hidden',
      }}
      onClick={(e) => e.stopPropagation()}
      className={cn(
        'fixed z-50 overflow-y-auto rounded-xl border bg-popover p-3 text-popover-foreground shadow-xl',
        isFolder
          ? 'w-[min(16rem,calc(100vw-16px))]'
          : 'w-[min(316px,calc(100vw-16px))]',
      )}
    >
      <div className="space-y-3">
        {/* Header */}
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-foreground">
            {isFolder ? 'Folder color' : 'Icon & color'}
          </span>
          <div className="flex items-center gap-1">
            {hasCustomAppearance && (
              <button
                type="button"
                data-testid="appearance-reset-btn"
                onClick={() => onSelect({ icon: null, iconColor: null })}
                className="inline-flex items-center gap-1 rounded px-2 py-1 sm:px-1.5 sm:py-0.5 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground transition-colors cursor-pointer"
              >
                <RotateCcw className="size-3" />
                <span>Reset</span>
              </button>
            )}
            <button
              type="button"
              aria-label="Close appearance picker"
              onClick={onClose}
              className="rounded p-1.5 sm:p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground transition-colors cursor-pointer"
            >
              <X className="size-3.5" />
            </button>
          </div>
        </div>

        {/* Color Swatches */}
        <div className="space-y-1.5">
          <div className="text-[11px] font-medium text-muted-foreground">
            Color
          </div>
          <div className="grid grid-cols-7 gap-1.5">
            <button
              type="button"
              title="Default color"
              aria-label="Default color"
              aria-pressed={activeColor === null}
              onClick={() => onSelect({ iconColor: null })}
              className={cn(
                'size-8 sm:size-7 rounded-lg border flex items-center justify-center transition-all cursor-pointer bg-muted/40 hover:bg-muted',
                activeColor === null && 'ring-2 ring-ring ring-offset-1 ring-offset-popover',
              )}
            >
              <span className="size-3.5 rounded-full border border-muted-foreground/50 relative overflow-hidden">
                <span className="absolute inset-0 border-t border-muted-foreground/60 rotate-45 translate-y-1/2" />
              </span>
            </button>
            {REM_COLOR_OPTIONS.map((color) => {
              const selected = activeColor === color.id
              return (
                <button
                  key={color.id}
                  type="button"
                  title={color.label}
                  aria-label={`${color.label} color`}
                  aria-pressed={selected}
                  data-color-swatch={color.id}
                  onClick={() => onSelect({ iconColor: color.id })}
                  className={cn(
                    'size-8 sm:size-7 rounded-lg flex items-center justify-center transition-all cursor-pointer',
                    color.swatchClass,
                    selected
                      ? 'ring-2 ring-foreground ring-offset-2 ring-offset-popover scale-105'
                      : 'opacity-85 hover:opacity-100',
                  )}
                >
                  {selected && (
                    <Check className="size-3.5 text-white stroke-[2.75]" />
                  )}
                </button>
              )
            })}
          </div>
        </div>

        {/* Document Icon Picker */}
        {!isFolder && (
          <div className="space-y-2 border-t pt-2.5">
            <div className="relative">
              <Search className="size-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={iconQuery}
                onChange={(e) => setIconQuery(e.target.value)}
                placeholder="Filter icons..."
                aria-label="Filter icons"
                className="h-9 sm:h-8 w-full rounded-md border border-input bg-background pl-8 pr-7 text-base sm:text-xs placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              {iconQuery && (
                <button
                  type="button"
                  aria-label="Clear icon search"
                  onClick={() => setIconQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  <X className="size-3" />
                </button>
              )}
            </div>

            {iconsByCategory.length === 0 ? (
              <div className="py-4 text-center text-xs text-muted-foreground">
                No matching icons
              </div>
            ) : (
              <div className="max-h-[240px] overflow-y-auto pr-0.5 space-y-2.5">
                {iconsByCategory.map((group) => (
                  <div key={group.category} className="space-y-1">
                    <div className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground px-0.5">
                      {group.category}
                    </div>
                    <div className="grid grid-cols-6 gap-1">
                      {group.items.map((opt) => {
                        const Icon = opt.icon
                        const isSelected =
                          activeIcon === opt.id ||
                          (activeIcon === null && opt.id === 'file-text')
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            title={opt.label}
                            aria-label={`${opt.label} icon`}
                            aria-pressed={isSelected}
                            data-icon-option={opt.id}
                            onClick={() =>
                              onSelect({
                                icon: opt.id === 'file-text' ? null : opt.id,
                              })
                            }
                            className={cn(
                              'h-8 rounded-md border flex items-center justify-center transition-colors cursor-pointer',
                              isSelected
                                ? 'border-primary bg-primary/12 ring-1 ring-primary/40'
                                : 'border-transparent hover:bg-accent',
                            )}
                          >
                            <Icon
                              className={cn(
                                'size-4',
                                activeColorCfg
                                  ? activeColorCfg.iconClass
                                  : isSelected
                                    ? 'text-foreground'
                                    : 'text-muted-foreground',
                              )}
                            />
                          </button>
                        )
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>,
    document.body,
  )
}
