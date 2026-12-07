import * as React from 'react'
import { Check, Minus } from 'lucide-react'
import { cn } from '@/lib/utils'

export interface CheckboxProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'onChange'> {
  checked?: boolean | 'indeterminate'
  onCheckedChange?: (checked: boolean) => void
}

export function Checkbox({
  checked = false,
  onCheckedChange,
  className,
  onClick,
  ...props
}: CheckboxProps) {
  const isIndeterminate = checked === 'indeterminate'
  const isChecked = checked === true

  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={isIndeterminate ? 'mixed' : isChecked}
      data-state={
        isIndeterminate ? 'indeterminate' : isChecked ? 'checked' : 'unchecked'
      }
      onClick={(e) => {
        onClick?.(e)
        if (!e.defaultPrevented) {
          onCheckedChange?.(checked !== true)
        }
      }}
      className={cn(
        'peer inline-flex size-4 shrink-0 items-center justify-center rounded-[4px] border shadow-xs transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50',
        isChecked || isIndeterminate
          ? 'border-primary bg-primary text-primary-foreground'
          : 'border-input bg-background/60 dark:bg-input/30 hover:border-foreground/40',
        className,
      )}
      {...props}
    >
      {isIndeterminate ? (
        <Minus className="size-3 stroke-[2.75]" />
      ) : isChecked ? (
        <Check className="size-3 stroke-[2.75]" />
      ) : null}
    </button>
  )
}
