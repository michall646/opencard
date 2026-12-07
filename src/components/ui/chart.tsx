import * as React from 'react'
import * as RechartsPrimitive from 'recharts'
import type {
  DefaultLegendContentProps,
  TooltipContentProps,
  TooltipPayloadEntry,
} from 'recharts'
import { cn } from '@/lib/utils'

const THEMES = { light: '', dark: '.dark' } as const

export type ChartConfig = {
  [k in string]: {
    label?: React.ReactNode
    icon?: React.ComponentType<{ className?: string }>
  } & (
    | { color?: string; theme?: never }
    | { color?: never; theme: Record<keyof typeof THEMES, string> }
  )
}

interface ChartContextValue {
  config: ChartConfig
}

const ChartContext = React.createContext<ChartContextValue | null>(null)

function useChart() {
  const ctx = React.useContext(ChartContext)
  if (!ctx) {
    throw new Error('useChart must be used within a <ChartContainer />')
  }
  return ctx
}

export interface ChartContainerProps extends React.ComponentProps<'div'> {
  config: ChartConfig
  children: React.ReactNode
}

export function ChartContainer({
  id,
  className,
  children,
  config,
  ...props
}: ChartContainerProps) {
  const uniqueId = React.useId()
  const chartId = `chart-${id ?? uniqueId.replace(/:/g, '')}`

  return (
    <ChartContext.Provider value={{ config }}>
      <div
        data-slot="chart"
        data-chart={chartId}
        className={cn(
          'flex aspect-video justify-center text-xs',
          "[&_.recharts-cartesian-axis-tick_text]:fill-muted-foreground",
          "[&_.recharts-cartesian-grid_line[stroke='#ccc']]:stroke-border/50",
          '[&_.recharts-curve.recharts-tooltip-cursor]:stroke-border',
          "[&_.recharts-polar-grid_[stroke='#ccc']]:stroke-border",
          '[&_.recharts-radial-bar-background-sector]:fill-muted',
          '[&_.recharts-rectangle.recharts-tooltip-cursor]:fill-muted',
          "[&_.recharts-reference-line_[stroke='#ccc']]:stroke-border",
          "[&_.recharts-dot[stroke='#fff']]:stroke-transparent",
          '[&_.recharts-layer]:outline-none',
          "[&_.recharts-sector[stroke='#fff']]:stroke-transparent",
          '[&_.recharts-sector]:outline-none',
          '[&_.recharts-surface]:outline-none',
          className,
        )}
        {...props}
      >
        <ChartStyle id={chartId} config={config} />
        <RechartsPrimitive.ResponsiveContainer>
          {children}
        </RechartsPrimitive.ResponsiveContainer>
      </div>
    </ChartContext.Provider>
  )
}

export function ChartStyle({ id, config }: { id: string; config: ChartConfig }) {
  const colorEntries = Object.entries(config).filter(
    ([, item]) => item.theme !== undefined || item.color !== undefined,
  )

  if (colorEntries.length === 0) {
    return null
  }

  const cssText = Object.entries(THEMES)
    .map(([themeName, prefix]) => {
      const rules = colorEntries
        .map(([key, item]) => {
          const val =
            item.theme?.[themeName as keyof typeof THEMES] ?? item.color
          return val ? `  --color-${key}: ${val};` : null
        })
        .filter((line): line is string => line !== null)
        .join('\n')

      return `${prefix} [data-chart=${id}] {\n${rules}\n}`
    })
    .join('\n')

  return <style dangerouslySetInnerHTML={{ __html: cssText }} />
}

export const ChartTooltip = RechartsPrimitive.Tooltip

type TooltipValue = number | string | ReadonlyArray<number | string>
type TooltipName = number | string

export interface ChartTooltipContentProps
  extends Partial<TooltipContentProps<TooltipValue, TooltipName>>,
    Omit<React.ComponentProps<'div'>, 'content'> {
  hideLabel?: boolean
  hideIndicator?: boolean
  indicator?: 'line' | 'dot' | 'dashed'
  nameKey?: string
  labelKey?: string
}

function getConfigForEntry(
  config: ChartConfig,
  entry: unknown,
  key: string,
) {
  if (typeof entry !== 'object' || entry === null) {
    return undefined
  }
  const record = entry as Record<string, unknown>
  const nested =
    typeof record.payload === 'object' && record.payload !== null
      ? (record.payload as Record<string, unknown>)
      : undefined

  let resolvedKey = key
  if (typeof record[key] === 'string') {
    resolvedKey = record[key] as string
  } else if (nested && typeof nested[key] === 'string') {
    resolvedKey = nested[key] as string
  }

  return resolvedKey in config ? config[resolvedKey] : config[key]
}

export function ChartTooltipContent({
  active,
  payload,
  className,
  indicator = 'dot',
  hideLabel = false,
  hideIndicator = false,
  label,
  labelFormatter,
  labelClassName,
  formatter,
  color,
  nameKey,
  labelKey,
}: ChartTooltipContentProps) {
  const { config } = useChart()

  const resolvedLabel = React.useMemo(() => {
    if (hideLabel || !payload || payload.length === 0) {
      return null
    }
    const first = payload[0]
    const key = `${labelKey ?? first?.dataKey ?? first?.name ?? 'value'}`
    const itemConfig = getConfigForEntry(config, first, key)
    const rawValue =
      !labelKey && (typeof label === 'string' || typeof label === 'number')
        ? (config[String(label)]?.label ?? label)
        : (itemConfig?.label ?? label)

    if (labelFormatter) {
      return (
        <div className={cn('font-medium', labelClassName)}>
          {labelFormatter(rawValue, payload)}
        </div>
      )
    }
    if (rawValue === undefined || rawValue === null) {
      return null
    }
    return <div className={cn('font-medium', labelClassName)}>{rawValue}</div>
  }, [label, labelFormatter, payload, hideLabel, labelClassName, config, labelKey])

  if (!active || !payload || payload.length === 0) {
    return null
  }

  const visibleItems = payload.filter((item) => item.type !== 'none')
  const nestLabel = visibleItems.length === 1 && indicator !== 'dot'

  return (
    <div
      className={cn(
        'border-border/60 bg-background grid min-w-[8rem] items-start gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs shadow-xl',
        className,
      )}
    >
      {!nestLabel ? resolvedLabel : null}
      <div className="grid gap-1.5">
        {visibleItems.map((item: TooltipPayloadEntry, index: number) => {
          const key = `${nameKey ?? item.name ?? item.dataKey ?? 'value'}`
          const itemConfig = getConfigForEntry(config, item, key)
          const rawPayload =
            typeof item.payload === 'object' && item.payload !== null
              ? (item.payload as Record<string, unknown>)
              : undefined
          const indicatorColor =
            color ??
            (typeof rawPayload?.fill === 'string' ? rawPayload.fill : undefined) ??
            item.color

          return (
            <div
              key={`${String(item.dataKey ?? item.name ?? index)}-${index}`}
              className={cn(
                '[&>svg]:text-muted-foreground flex w-full flex-wrap items-stretch gap-2 [&>svg]:h-2.5 [&>svg]:w-2.5',
                indicator === 'dot' && 'items-center',
              )}
            >
              {formatter && item.value !== undefined && item.name !== undefined ? (
                formatter(item.value, item.name, item, index, payload)
              ) : (
                <>
                  {itemConfig?.icon ? (
                    <itemConfig.icon />
                  ) : (
                    !hideIndicator && (
                      <div
                        className={cn('shrink-0 rounded-[2px]', {
                          'h-2.5 w-2.5': indicator === 'dot',
                          'w-1': indicator === 'line',
                          'w-0 border-[1.5px] border-dashed bg-transparent':
                            indicator === 'dashed',
                          'my-0.5': nestLabel && indicator === 'dashed',
                        })}
                        style={{
                          backgroundColor:
                            indicator === 'dashed' ? 'transparent' : indicatorColor,
                          borderColor: indicatorColor,
                        }}
                      />
                    )
                  )}
                  <div
                    className={cn(
                      'flex flex-1 justify-between gap-3 leading-none',
                      nestLabel ? 'items-end' : 'items-center',
                    )}
                  >
                    <div className="grid gap-1">
                      {nestLabel ? resolvedLabel : null}
                      <span className="text-muted-foreground">
                        {itemConfig?.label ?? item.name}
                      </span>
                    </div>
                    {item.value !== undefined && item.value !== null && (
                      <span className="text-foreground font-mono font-medium tabular-nums">
                        {typeof item.value === 'number'
                          ? item.value.toLocaleString()
                          : String(item.value)}
                      </span>
                    )}
                  </div>
                </>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

export const ChartLegend = RechartsPrimitive.Legend

export interface ChartLegendContentProps
  extends React.ComponentProps<'div'>,
    Pick<DefaultLegendContentProps, 'payload' | 'verticalAlign'> {
  hideIcon?: boolean
  nameKey?: string
}

export function ChartLegendContent({
  className,
  hideIcon = false,
  payload,
  verticalAlign = 'bottom',
  nameKey,
}: ChartLegendContentProps) {
  const { config } = useChart()

  if (!payload || payload.length === 0) {
    return null
  }

  const visible = payload.filter((item) => item.type !== 'none')
  if (visible.length === 0) {
    return null
  }

  return (
    <div
      className={cn(
        'flex flex-wrap items-center justify-center gap-4',
        verticalAlign === 'top' ? 'pb-3' : 'pt-3',
        className,
      )}
    >
      {visible.map((item, idx) => {
        const key = `${nameKey ?? item.dataKey ?? 'value'}`
        const itemConfig = getConfigForEntry(config, item, key)

        return (
          <div
            key={`${String(item.value ?? item.dataKey ?? idx)}-${idx}`}
            className="[&>svg]:text-muted-foreground flex items-center gap-1.5 [&>svg]:h-3 [&>svg]:w-3"
          >
            {itemConfig?.icon && !hideIcon ? (
              <itemConfig.icon />
            ) : (
              !hideIcon && (
                <div
                  className="h-2 w-2 shrink-0 rounded-[2px]"
                  style={{ backgroundColor: item.color }}
                />
              )
            )}
            <span>{itemConfig?.label ?? item.value}</span>
          </div>
        )
      })}
    </div>
  )
}
