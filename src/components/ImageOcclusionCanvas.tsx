import { ImageOff } from 'lucide-react'
import { getRemColorConfig } from '@/lib/remAppearance'
import { useResolvedImageSrc } from '@/lib/useResolvedImageSrc'
import { cn } from '@/lib/utils'
import type { CardOcclusionMeta, RemColor } from '@/types/domain'

interface ImageOcclusionCanvasProps {
  occlusion: CardOcclusionMeta
  revealed: boolean
  peekAll?: boolean
  compact?: boolean
  accentColor?: RemColor | null
  className?: string
}

export function ImageOcclusionCanvas({
  occlusion,
  revealed,
  peekAll = false,
  compact = false,
  accentColor = null,
  className,
}: ImageOcclusionCanvasProps) {
  const colorCfg = getRemColorConfig(accentColor)
  const { resolvedUrl, loading } = useResolvedImageSrc(occlusion.imageSrc)

  if (loading) {
    return (
      <div className="h-44 w-full rounded-lg border bg-muted/40 flex items-center justify-center text-xs text-muted-foreground animate-pulse">
        Loading occluded image...
      </div>
    )
  }

  if (!resolvedUrl) {
    return (
      <div
        data-image-missing="true"
        className="rounded-lg border border-dashed bg-muted/30 px-4 py-6 flex items-center justify-center gap-2 text-xs text-muted-foreground"
      >
        <ImageOff className="size-4" />
        <span>Occluded image unavailable</span>
      </div>
    )
  }

  return (
    <div
      data-occlusion-canvas=""
      className={cn(
        'relative inline-block max-w-full select-none overflow-hidden rounded-lg border border-border/60 bg-muted/20',
        className,
      )}
    >
      <img
        src={resolvedUrl}
        alt="Occluded diagram"
        className={cn(
          'block w-auto max-w-full object-contain',
          compact ? 'max-h-56' : 'max-h-[440px]',
        )}
      />

      {occlusion.masks.map((mask) => {
        const isTarget = mask.groupIndex === occlusion.targetGroupIndex
        if (
          !isTarget &&
          occlusion.mode === 'hide_one_guess_one'
        ) {
          return null
        }

        const isRevealedTarget = isTarget && revealed
        const isPeekedOther = !isTarget && revealed && peekAll

        if (isPeekedOther) {
          return (
            <div
              key={mask.id}
              data-occlusion-mask={mask.id}
              data-mask-state="peeked"
              style={{
                left: `${mask.x * 100}%`,
                top: `${mask.y * 100}%`,
                width: `${mask.width * 100}%`,
                height: `${mask.height * 100}%`,
              }}
              className="absolute rounded-xs border border-amber-400/70 bg-amber-400/10 pointer-events-none"
            />
          )
        }

        if (isRevealedTarget) {
          return (
            <div
              key={mask.id}
              data-occlusion-mask={mask.id}
              data-mask-state="revealed"
              data-accent-color={colorCfg?.id}
              style={{
                left: `${mask.x * 100}%`,
                top: `${mask.y * 100}%`,
                width: `${mask.width * 100}%`,
                height: `${mask.height * 100}%`,
              }}
              className={cn(
                'absolute rounded-xs border-2 pointer-events-none flex items-end justify-start p-0.5',
                colorCfg?.occlusionRevealClass ??
                  'border-emerald-500 bg-emerald-500/15',
              )}
            >
              {mask.label && (
                <span
                  className={cn(
                    'rounded px-1 py-0.5 text-[10px] font-medium leading-none shadow-xs',
                    colorCfg?.occlusionLabelClass ??
                      'bg-emerald-600/90 text-white',
                  )}
                >
                  {mask.label}
                </span>
              )}
            </div>
          )
        }

        return (
          <div
            key={mask.id}
            data-occlusion-mask={mask.id}
            data-mask-state={isTarget ? 'target' : 'hidden'}
            style={{
              left: `${mask.x * 100}%`,
              top: `${mask.y * 100}%`,
              width: `${mask.width * 100}%`,
              height: `${mask.height * 100}%`,
            }}
            className={cn(
              'absolute rounded-xs flex items-center justify-center font-mono text-[10px] font-semibold pointer-events-none shadow-xs',
              isTarget
                ? 'bg-rose-500/95 border-2 border-rose-200 text-white'
                : 'bg-amber-400/95 border border-amber-700/60 text-amber-950',
            )}
          >
            {isTarget ? `c${mask.groupIndex}` : ''}
          </div>
        )
      })}
    </div>
  )
}
