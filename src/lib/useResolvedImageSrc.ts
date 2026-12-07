import { useEffect, useState } from 'react'
import { getMediaObjectUrl } from '@/db/mediaRepository'
import { parseMediaAssetId } from '@/lib/media'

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
