import {
  useState,
  type CSSProperties,
  type InputHTMLAttributes,
  type ReactNode,
} from 'react'
import { Minus, Plus, RotateCcw } from 'lucide-react'
import {
  ThemedSelect,
  type ThemedSelectProps,
} from '@/components/ui/themed-select'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

export function SettingsGroup({
  title,
  description,
  action,
  variant = 'default',
  settingId,
  highlighted = false,
  className,
  children,
}: {
  title?: string
  description?: string
  action?: ReactNode
  variant?: 'default' | 'danger'
  settingId?: string
  highlighted?: boolean
  className?: string
  children: ReactNode
}) {
  return (
    <section
      data-setting-id={settingId}
      className={cn('space-y-2', className)}
    >
      {(title || description || action) && (
        <div className="flex items-end justify-between gap-3 px-0.5">
          <div className="min-w-0 space-y-0.5">
            {title && (
              <h3
                className={cn(
                  'text-xs font-semibold tracking-tight',
                  variant === 'danger' ? 'text-destructive' : 'text-foreground',
                )}
              >
                {title}
              </h3>
            )}
            {description && (
              <p className="text-[11px] text-muted-foreground leading-relaxed">
                {description}
              </p>
            )}
          </div>
          {action && <div className="shrink-0">{action}</div>}
        </div>
      )}

      <div
        className={cn(
          'rounded-lg border divide-y divide-border/70 transition-colors',
          variant === 'danger'
            ? 'border-destructive/40 bg-destructive/5 divide-destructive/20'
            : 'bg-card/45',
          highlighted && 'ring-2 ring-primary/60 bg-accent/25',
        )}
      >
        {children}
      </div>
    </section>
  )
}

export function SettingRow({
  settingId,
  highlighted = false,
  label,
  description,
  htmlFor,
  badge,
  disabled = false,
  stacked = false,
  inlineControl = false,
  className,
  children,
}: {
  settingId?: string
  highlighted?: boolean
  label: ReactNode
  description?: ReactNode
  htmlFor?: string
  badge?: ReactNode
  disabled?: boolean
  stacked?: boolean
  inlineControl?: boolean
  className?: string
  children: ReactNode
}) {
  const LabelTag = htmlFor ? 'label' : 'div'

  return (
    <div
      data-setting-id={settingId}
      className={cn(
        'px-3.5 py-3 transition-colors',
        stacked
          ? 'flex flex-col gap-2.5'
          : inlineControl
            ? 'flex items-center justify-between gap-4'
            : 'flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-6',
        disabled && 'opacity-55',
        highlighted && 'bg-primary/8 ring-2 ring-inset ring-primary/50',
        className,
      )}
    >
      <div className="min-w-0 flex-1 space-y-0.5">
        <div className="flex flex-wrap items-center gap-2">
          <LabelTag
            {...(htmlFor ? { htmlFor } : {})}
            className={cn(
              'text-xs font-medium text-foreground leading-snug',
              htmlFor && !disabled && 'cursor-pointer',
            )}
          >
            {label}
          </LabelTag>
          {badge}
        </div>
        {description && (
          <div className="text-[11px] text-muted-foreground leading-relaxed">
            {description}
          </div>
        )}
      </div>

      <div
        className={cn(
          'shrink-0',
          !stacked && !inlineControl && 'w-full sm:w-auto',
        )}
      >
        {children}
      </div>
    </div>
  )
}

export type SettingsSelectProps = ThemedSelectProps

export function SettingsSelect(props: SettingsSelectProps) {
  return <ThemedSelect {...props} />
}

export function SettingsSlider({
  value,
  min,
  max,
  step = 1,
  onValueChange,
  disabled = false,
  className,
  id,
  'aria-label': ariaLabel,
}: {
  value: number
  min: number
  max: number
  step?: number
  onValueChange: (next: number) => void
  disabled?: boolean
  className?: string
  id?: string
  'aria-label'?: string
}) {
  const span = Math.max(1e-6, max - min)
  const rawPct = ((value - min) / span) * 100
  const clampedPct = Math.max(0, Math.min(100, rawPct))
  const clampedValue = Math.max(min, Math.min(max, value))

  return (
    <div
      className={cn(
        'relative flex items-center h-7 sm:h-5 w-full px-1.5 select-none',
        disabled && 'opacity-50',
        className,
      )}
    >
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={clampedValue}
        disabled={disabled}
        aria-label={ariaLabel}
        onChange={(e) => onValueChange(Number(e.target.value))}
        style={{ '--range-progress': `${clampedPct}%` } as CSSProperties}
        className="peer absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
      />
      <div
        aria-hidden="true"
        className="relative h-1 w-full rounded-full bg-foreground/15"
      >
        <div
          className="h-full rounded-full bg-primary transition-[width] duration-75"
          style={{ width: `${clampedPct}%` }}
        />
        <div
          style={{ left: `${clampedPct}%` }}
          className="pointer-events-none absolute top-1/2 -translate-x-1/2 -translate-y-1/2 size-4 sm:size-3.5 rounded-full bg-foreground ring-2 ring-background shadow-sm transition-transform duration-150 peer-hover:scale-115 peer-active:scale-120 peer-focus-visible:ring-4 peer-focus-visible:ring-ring/45"
        />
      </div>
    </div>
  )
}

export function SettingsStepper({
  value,
  min,
  max,
  step = 1,
  displayValue,
  isAuto = false,
  onChange,
  onResetAuto,
  decrementLabel,
  incrementLabel,
  resetLabel = 'Reset to Auto',
  disabled = false,
  className,
}: {
  value: number
  min: number
  max: number
  step?: number
  displayValue: string
  isAuto?: boolean
  onChange: (next: number) => void
  onResetAuto?: () => void
  decrementLabel: string
  incrementLabel: string
  resetLabel?: string
  disabled?: boolean
  className?: string
}) {
  const canDecrement = !disabled && value > min + 1e-9
  const canIncrement = !disabled && value < max - 1e-9

  function stepBy(delta: number) {
    const next = Math.max(min, Math.min(max, value + delta))
    onChange(Number(next.toFixed(6)))
  }

  return (
    <div className={cn('inline-flex items-center gap-1.5', className)}>
      <div className="inline-flex items-center rounded-md border border-input bg-background shadow-2xs overflow-hidden h-10 sm:h-8">
        <button
          type="button"
          aria-label={decrementLabel}
          disabled={!canDecrement}
          onClick={() => stepBy(-step)}
          className="inline-flex items-center justify-center px-2.5 h-full border-r border-input/70 text-muted-foreground hover:bg-accent hover:text-foreground transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
        >
          <Minus className="size-3.5" />
        </button>

        <span
          className={cn(
            'min-w-24 px-2.5 text-center text-xs font-medium tabular-nums select-none',
            isAuto ? 'text-muted-foreground' : 'text-foreground',
          )}
        >
          {displayValue}
        </span>

        <button
          type="button"
          aria-label={incrementLabel}
          disabled={!canIncrement}
          onClick={() => stepBy(step)}
          className="inline-flex items-center justify-center px-2.5 h-full border-l border-input/70 text-muted-foreground hover:bg-accent hover:text-foreground transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
        >
          <Plus className="size-3.5" />
        </button>
      </div>

      {!isAuto && onResetAuto && (
        <button
          type="button"
          title={resetLabel}
          aria-label={resetLabel}
          disabled={disabled}
          onClick={onResetAuto}
          className="inline-flex items-center justify-center size-10 sm:size-8 rounded-md border border-input bg-background text-muted-foreground hover:bg-accent hover:text-foreground transition-colors cursor-pointer disabled:opacity-35"
        >
          <RotateCcw className="size-3.5" />
        </button>
      )}
    </div>
  )
}

export function BufferedNumberInput({
  value,
  min,
  max,
  step = 1,
  onCommit,
  className,
  ...rest
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'> & {
  value: number
  min: number
  max: number
  step?: number
  onCommit: (next: number) => void
}) {
  const [text, setText] = useState(String(value))
  const [editing, setEditing] = useState(false)

  const displayValue = editing ? text : String(value)

  function commitValue(raw: string) {
    const num = Number(raw)
    if (!Number.isFinite(num) || raw.trim() === '') {
      setText(String(value))
      return
    }
    const clamped = Math.max(min, Math.min(max, num))
    setText(String(clamped))
    onCommit(clamped)
  }

  return (
    <input
      type="number"
      min={min}
      max={max}
      step={step}
      value={displayValue}
      onFocus={() => {
        setText(String(value))
        setEditing(true)
      }}
      onBlur={(e) => {
        setEditing(false)
        commitValue(e.target.value)
      }}
      onChange={(e) => {
        const raw = e.target.value
        setText(raw)
        const num = Number(raw)
        if (
          raw.trim() !== '' &&
          Number.isFinite(num) &&
          num >= min &&
          num <= max
        ) {
          onCommit(num)
        }
      }}
      className={cn(
        'w-full rounded-md border border-input bg-background px-3 py-1.5 min-h-10 sm:min-h-8 text-sm sm:text-xs tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring',
        className,
      )}
      {...rest}
    />
  )
}

export function CompactUnitInput({
  id,
  value,
  min,
  max,
  step = 1,
  unit,
  'aria-label': ariaLabel,
  onCommit,
}: {
  id?: string
  value: number
  min: number
  max: number
  step?: number
  unit: string
  'aria-label'?: string
  onCommit: (next: number) => void
}) {
  return (
    <div className="inline-flex items-center gap-1 rounded-md border border-input bg-background/80 px-2 h-8 sm:h-7 focus-within:ring-2 focus-within:ring-ring focus-within:border-ring shrink-0">
      <BufferedNumberInput
        id={id}
        aria-label={ariaLabel}
        min={min}
        max={max}
        step={step}
        value={value}
        onCommit={onCommit}
        className="w-11 sm:w-10 bg-transparent border-0 p-0 min-h-0 h-auto text-right text-xs font-semibold tabular-nums text-foreground focus-visible:ring-0 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
      />
      <span className="text-[11px] text-muted-foreground select-none">
        {unit}
      </span>
    </div>
  )
}

function getDailyPaceLabel(cards: number): string {
  if (cards < 20) return 'Light'
  if (cards < 50) return 'Balanced'
  if (cards < 110) return 'Focused'
  return 'Intense'
}

export function DailyCardGoalControl({
  value,
  onChange,
  settingId,
  highlighted = false,
  inputId = 'daily-card-goal-input',
  description = 'Target cards reviewed each day across your workspace.',
}: {
  value: number
  onChange: (next: number) => void
  settingId?: string
  highlighted?: boolean
  inputId?: string
  description?: string
}) {
  return (
    <div
      data-setting-id={settingId}
      className={cn(
        'px-3.5 py-3.5 space-y-2.5 transition-colors',
        highlighted && 'bg-primary/8 ring-2 ring-inset ring-primary/50',
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-0.5 min-w-0">
          <label
            htmlFor={inputId}
            className="text-xs font-medium text-foreground"
          >
            Daily card goal
          </label>
          <p className="text-[11px] text-muted-foreground">
            {description} · {getDailyPaceLabel(value)}
          </p>
        </div>

        <CompactUnitInput
          id={inputId}
          aria-label="Daily card goal"
          min={1}
          max={1000}
          unit="cards"
          value={value}
          onCommit={(v) => onChange(Math.round(v))}
        />
      </div>

      <div className="space-y-1">
        <SettingsSlider
          min={5}
          max={200}
          step={5}
          aria-label="Daily card goal slider"
          value={value}
          onValueChange={(v) => onChange(Math.round(v))}
        />
        <div className="flex justify-between text-[10px] text-muted-foreground/80 tabular-nums px-1.5">
          <span>5</span>
          <span>200</span>
        </div>
      </div>
    </div>
  )
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onSelect,
  ariaLabel,
  className,
}: {
  options: Array<{ value: T; label: string; icon?: ReactNode }>
  value: T
  onSelect: (val: T) => void
  ariaLabel?: string
  className?: string
}) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={cn(
        'grid gap-1 rounded-lg border bg-muted/40 p-0.5',
        className,
      )}
      style={{
        gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))`,
      }}
    >
      {options.map((opt) => {
        const active = value === opt.value
        return (
          <button
            key={opt.value}
            type="button"
            aria-pressed={active}
            onClick={() => onSelect(opt.value)}
            className={cn(
              'inline-flex items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 min-h-9 sm:min-h-7 text-xs font-medium transition-colors cursor-pointer truncate',
              active
                ? 'bg-background text-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {opt.icon}
            <span>{opt.label}</span>
          </button>
        )
      })}
    </div>
  )
}

export function UnsavedChangesBar({
  visible,
  saving = false,
  saveLabel = 'Save Changes',
  onDiscard,
  onSave,
}: {
  visible: boolean
  saving?: boolean
  saveLabel?: string
  onDiscard: () => void
  onSave?: () => void
}) {
  if (!visible) return null

  return (
    <div
      role="region"
      aria-label="Unsaved changes"
      className="sticky bottom-0 z-10 -mx-4 sm:-mx-6 px-4 sm:px-6 py-3 border-t bg-popover/95 backdrop-blur-xs flex flex-wrap items-center justify-between gap-2.5 shadow-sm"
    >
      <div className="flex items-center gap-2 text-xs text-foreground">
        <span className="size-2 rounded-full bg-warning shrink-0" />
        <span className="font-medium">Unsaved changes</span>
      </div>
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={saving}
          onClick={onDiscard}
        >
          Discard
        </Button>
        {onSave ? (
          <Button type="button" size="sm" disabled={saving} onClick={onSave}>
            {saveLabel}
          </Button>
        ) : (
          <Button type="submit" size="sm" disabled={saving}>
            {saveLabel}
          </Button>
        )}
      </div>
    </div>
  )
}
