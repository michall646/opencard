import {
  Children,
  Fragment,
  isValidElement,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react'
import { Check, ChevronDown } from 'lucide-react'
import { FloatingPortal } from '@/components/FloatingPortal'
import { useFloatingPosition } from '@/lib/useFloatingPosition'
import { cn } from '@/lib/utils'

interface ParsedOption {
  kind: 'option'
  index: number
  value: string
  label: string
  disabled: boolean
}

interface ParsedGroup {
  kind: 'group'
  label: string
  options: ParsedOption[]
}

type ParsedNode = ParsedOption | ParsedGroup

function extractText(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') {
    return String(node)
  }
  if (Array.isArray(node)) {
    return node.map(extractText).join('')
  }
  if (isValidElement<{ children?: ReactNode }>(node)) {
    return extractText(node.props.children)
  }
  return ''
}

function parseSelectChildren(
  children: ReactNode,
  counter: { current: number } = { current: 0 },
): ParsedNode[] {
  const result: ParsedNode[] = []

  Children.forEach(children, (child) => {
    if (!isValidElement(child)) return

    if (child.type === Fragment) {
      const fragmentEl = child as ReactElement<{ children?: ReactNode }>
      result.push(...parseSelectChildren(fragmentEl.props.children, counter))
      return
    }

    if (child.type === 'optgroup') {
      const groupEl = child as ReactElement<{
        label?: string
        children?: ReactNode
      }>
      const groupOptions: ParsedOption[] = []
      for (const nested of parseSelectChildren(groupEl.props.children, counter)) {
        if (nested.kind === 'option') {
          groupOptions.push(nested)
        }
      }
      result.push({
        kind: 'group',
        label: groupEl.props.label ?? '',
        options: groupOptions,
      })
      return
    }

    if (child.type === 'option') {
      const optEl = child as ReactElement<{
        value?: string | number
        disabled?: boolean
        children?: ReactNode
      }>
      const label = extractText(optEl.props.children).trim()
      const rawVal =
        optEl.props.value !== undefined ? String(optEl.props.value) : label
      const index = counter.current++
      result.push({
        kind: 'option',
        index,
        value: rawVal,
        label: label || rawVal,
        disabled: Boolean(optEl.props.disabled),
      })
    }
  })

  return result
}

export interface ThemedSelectProps {
  id?: string
  value?: string | number
  onValueChange?: (value: string) => void
  onChange?: (event: { target: { value: string } }) => void
  children?: ReactNode
  placeholder?: string
  disabled?: boolean
  'aria-label'?: string
  'aria-labelledby'?: string
  title?: string
  className?: string
  wrapperClassName?: string
  menuClassName?: string
}

export function ThemedSelect({
  id,
  value,
  onValueChange,
  onChange,
  children,
  placeholder = 'Select...',
  disabled = false,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
  title,
  className,
  wrapperClassName,
  menuClassName,
}: ThemedSelectProps) {
  const [open, setOpen] = useState(false)
  const [highlightedIndex, setHighlightedIndex] = useState(-1)
  const [triggerWidth, setTriggerWidth] = useState(0)

  const triggerRef = useRef<HTMLButtonElement>(null)
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([])
  const highlightedIndexRef = useRef(-1)
  const listboxId = useId()

  const stringValue = value !== undefined && value !== null ? String(value) : ''

  const parsedNodes = useMemo(() => parseSelectChildren(children), [children])

  const flatOptions = useMemo(() => {
    const out: ParsedOption[] = []
    for (const node of parsedNodes) {
      if (node.kind === 'option') {
        out.push(node)
      } else {
        out.push(...node.options)
      }
    }
    return out
  }, [parsedNodes])

  const selectedOption = useMemo(
    () => flatOptions.find((o) => o.value === stringValue) ?? null,
    [flatOptions, stringValue],
  )

  const { floatingRef, style: floatingStyle } = useFloatingPosition({
    open,
    anchorRef: triggerRef,
    preferredPlacement: 'bottom',
    align: 'end',
    offset: 6,
    margin: 10,
    maxHeightCap: 300,
    fallbackWidth: 200,
    fallbackHeight: 220,
  })

  function setActiveHighlight(idx: number) {
    highlightedIndexRef.current = idx
    setHighlightedIndex(idx)
  }

  function openMenu() {
    if (disabled) return
    if (triggerRef.current) {
      setTriggerWidth(triggerRef.current.getBoundingClientRect().width)
    }
    const currentIdx = flatOptions.findIndex(
      (o) => o.value === stringValue && !o.disabled,
    )
    const firstEnabled = flatOptions.findIndex((o) => !o.disabled)
    setActiveHighlight(currentIdx >= 0 ? currentIdx : firstEnabled)
    setOpen(true)
  }

  function closeMenu(restoreFocus = false) {
    setOpen(false)
    if (restoreFocus) {
      triggerRef.current?.focus()
    }
  }

  function commitSelection(nextValue: string) {
    onValueChange?.(nextValue)
    onChange?.({ target: { value: nextValue } })
    closeMenu(true)
  }

  function moveHighlight(delta: 1 | -1) {
    if (flatOptions.length === 0) return
    let next = highlightedIndexRef.current
    for (let i = 0; i < flatOptions.length; i++) {
      next = (next + delta + flatOptions.length) % flatOptions.length
      if (!flatOptions[next].disabled) {
        setActiveHighlight(next)
        optionRefs.current[next]?.scrollIntoView?.({ block: 'nearest' })
        return
      }
    }
  }

  function jumpHighlight(edge: 'first' | 'last') {
    const indices =
      edge === 'first'
        ? flatOptions.map((_, i) => i)
        : flatOptions.map((_, i) => flatOptions.length - 1 - i)
    for (const idx of indices) {
      if (!flatOptions[idx].disabled) {
        setActiveHighlight(idx)
        optionRefs.current[idx]?.scrollIntoView?.({ block: 'nearest' })
        return
      }
    }
  }

  useEffect(() => {
    if (!open) return

    function handlePointerDown(e: MouseEvent) {
      const target = e.target as Node | null
      if (!target) return
      if (
        !triggerRef.current?.contains(target) &&
        !floatingRef.current?.contains(target)
      ) {
        setOpen(false)
      }
    }

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        setOpen(false)
        triggerRef.current?.focus()
        return
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        e.stopPropagation()
        moveHighlight(1)
        return
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault()
        e.stopPropagation()
        moveHighlight(-1)
        return
      }
      if (e.key === 'Home') {
        e.preventDefault()
        e.stopPropagation()
        jumpHighlight('first')
        return
      }
      if (e.key === 'End') {
        e.preventDefault()
        e.stopPropagation()
        jumpHighlight('last')
        return
      }
      if (e.key === 'Enter' || e.key === ' ') {
        const activeOpt = flatOptions[highlightedIndexRef.current]
        if (activeOpt && !activeOpt.disabled) {
          e.preventDefault()
          e.stopPropagation()
          commitSelection(activeOpt.value)
        }
        return
      }
      if (e.key === 'Tab') {
        setOpen(false)
      }
    }

    document.addEventListener('mousedown', handlePointerDown)
    window.addEventListener('keydown', handleKeyDown, true)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      window.removeEventListener('keydown', handleKeyDown, true)
    }
  })

  function renderOptionButton(opt: ParsedOption) {
    const idx = opt.index
    const isSelected = opt.value === stringValue
    const isHighlighted = idx === highlightedIndex

    return (
      <button
        key={`${idx}-${opt.value}`}
        ref={(el) => {
          optionRefs.current[idx] = el
        }}
        type="button"
        role="option"
        aria-selected={isSelected}
        data-option-value={opt.value}
        disabled={opt.disabled}
        onMouseEnter={() => {
          if (!opt.disabled) setActiveHighlight(idx)
        }}
        onClick={() => {
          if (!opt.disabled) commitSelection(opt.value)
        }}
        className={cn(
          'w-full flex items-center justify-between gap-2.5 rounded-md px-2.5 py-2 sm:py-1.5 text-left text-xs transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed',
          isHighlighted
            ? 'bg-accent text-accent-foreground'
            : 'text-popover-foreground hover:bg-accent/70',
          isSelected && 'font-medium',
        )}
      >
        <span className="truncate">{opt.label}</span>
        {isSelected && <Check className="size-3.5 text-primary shrink-0" />}
      </button>
    )
  }

  return (
    <div
      className={cn('relative w-full sm:w-auto sm:min-w-44', wrapperClassName)}
    >
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        title={title}
        data-value={stringValue}
        disabled={disabled}
        onClick={() => {
          if (open) {
            closeMenu(false)
          } else {
            openMenu()
          }
        }}
        onKeyDown={(e) => {
          if (disabled) return
          if (
            !open &&
            (e.key === 'ArrowDown' ||
              e.key === 'ArrowUp' ||
              e.key === 'Enter' ||
              e.key === ' ')
          ) {
            e.preventDefault()
            openMenu()
          }
        }}
        className={cn(
          'w-full flex items-center justify-between gap-2 rounded-md border border-input bg-background px-3 py-1.5 min-h-10 sm:min-h-8 text-xs font-medium text-foreground shadow-2xs outline-none transition-colors cursor-pointer hover:border-foreground/30 hover:bg-accent/35 focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50',
          open && 'border-ring ring-2 ring-ring/30',
          className,
        )}
      >
        <span
          className={cn(
            'truncate text-left',
            !selectedOption && 'text-muted-foreground',
          )}
        >
          {selectedOption ? selectedOption.label : placeholder}
        </span>
        <ChevronDown
          aria-hidden="true"
          className={cn(
            'size-3.5 text-muted-foreground shrink-0 transition-transform duration-150',
            open && 'rotate-180',
          )}
        />
      </button>

      {open && (
        <FloatingPortal>
          <div
            ref={floatingRef}
            id={listboxId}
            role="listbox"
            aria-label={ariaLabel ?? 'Options'}
            style={{
              ...floatingStyle,
              minWidth: Math.max(triggerWidth, 180),
            }}
            className={cn(
              'z-[70] rounded-lg border border-border bg-popover text-popover-foreground shadow-xl p-1 space-y-0.5',
              menuClassName,
            )}
          >
            {parsedNodes.map((node, i) => {
              if (node.kind === 'option') {
                return renderOptionButton(node)
              }
              return (
                <div key={`grp-${i}-${node.label}`} className="py-0.5">
                  {node.label && (
                    <div className="px-2.5 pt-1.5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                      {node.label}
                    </div>
                  )}
                  <div className="space-y-0.5">
                    {node.options.map((opt) => renderOptionButton(opt))}
                  </div>
                </div>
              )
            })}
          </div>
        </FloatingPortal>
      )}
    </div>
  )
}
