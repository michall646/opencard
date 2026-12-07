import { useEffect, useState } from 'react'
import { ImageOff, Maximize2, X } from 'lucide-react'
import { getMediaObjectUrl } from '@/db/mediaRepository'
import { parseMediaAssetId } from '@/lib/media'
import { cn } from '@/lib/utils'

interface LocalImageProps {
  src: string
  alt?: string
  width?: number | null
  compact?: boolean
  zoomable?: boolean
  className?: string
}

export function useResolvedImageSrc(src: string): {
  resolvedUrl: string | null
  loading: boolean
} {
  const mediaId = parseMediaAssetId(src)
  const [loaded, setLoaded] = useState<{
    key: string
    url: string | null
  } | null>(null)

  useEffect(() => {
    if (!mediaId) return
    let active = true
    void getMediaObjectUrl(mediaId).then((url) => {
      if (active) {
        setLoaded({ key: src, url })
      }
    })
    return () => {
      active = false
    }
  }, [mediaId, src])

  if (!mediaId) {
    return { resolvedUrl: src || null, loading: false }
  }
  if (!loaded || loaded.key !== src) {
    return { resolvedUrl: null, loading: true }
  }
  return { resolvedUrl: loaded.url, loading: false }
}

export function LocalImage({
  src,
  alt = '',
  width = null,
  compact = false,
  zoomable = true,
  className,
}: LocalImageProps) {
  const { resolvedUrl, loading } = useResolvedImageSrc(src)
  const [zoomOpen, setZoomOpen] = useState(false)

  useEffect(() => {
    if (!zoomOpen) return
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.stopPropagation()
        setZoomOpen(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [zoomOpen])

  if (loading) {
    return (
      <span
        className={cn(
          'inline-flex items-center justify-center rounded-md border bg-muted/40 text-xs text-muted-foreground animate-pulse',
          compact ? 'h-8 w-14' : 'h-32 w-56',
          className,
        )}
      >
        Loading...
      </span>
    )
  }

  if (!resolvedUrl) {
    return (
      <span
        data-image-missing="true"
        className={cn(
          'inline-flex items-center gap-1.5 rounded-md border border-dashed bg-muted/30 px-2.5 py-1.5 text-xs text-muted-foreground',
          className,
        )}
      >
        <ImageOff className="size-3.5 shrink-0" />
        <span>{alt || 'Image unavailable'}</span>
      </span>
    )
  }

  const canZoom = zoomable && !compact

  return (
    <>
      <span className={cn('relative inline-block max-w-full align-middle', className)}>
        <img
          src={resolvedUrl}
          alt={alt}
          loading="lazy"
          style={
            compact
              ? undefined
              : width
                ? { width: `${width}px`, maxWidth: '100%' }
                : undefined
          }
          onClick={
            canZoom
              ? (e) => {
                  e.stopPropagation()
                  setZoomOpen(true)
                }
              : undefined
          }
          className={cn(
            'rounded-lg border border-border/60 object-contain bg-muted/20',
            compact
              ? 'max-h-12 max-w-20 inline-block'
              : 'max-h-[460px] w-auto max-w-full block',
            canZoom && 'cursor-zoom-in',
          )}
        />
        {canZoom && (
          <button
            type="button"
            aria-label="Zoom image"
            title="Zoom image"
            onClick={(e) => {
              e.stopPropagation()
              setZoomOpen(true)
            }}
            className="absolute bottom-2 right-2 rounded-md border bg-background/85 p-1 text-foreground opacity-0 group-hover/img:opacity-100 hover:bg-background transition-opacity cursor-pointer shadow-xs"
          >
            <Maximize2 className="size-3.5" />
          </button>
        )}
      </span>

      {zoomOpen && (
        <div
          role="dialog"
          aria-label={alt || 'Image preview'}
          onClick={(e) => {
            e.stopPropagation()
            setZoomOpen(false)
          }}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex flex-col items-center justify-center p-4 sm:p-8"
        >
          <button
            type="button"
            aria-label="Close image preview"
            onClick={(e) => {
              e.stopPropagation()
              setZoomOpen(false)
            }}
            className="absolute top-4 right-4 rounded-full bg-background/90 p-2 text-foreground shadow-lg hover:bg-background cursor-pointer"
          >
            <X className="size-4" />
          </button>
          <img
            src={resolvedUrl}
            alt={alt}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[85vh] max-w-[92vw] rounded-lg object-contain shadow-2xl"
          />
          {alt && (
            <div className="mt-3 rounded-md bg-background/85 px-3 py-1 text-xs text-foreground">
              {alt}
            </div>
          )}
        </div>
      )}
    </>
  )
}
