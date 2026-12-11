import type { Card, Rem } from '@/types/domain'

export const MEDIA_URL_PREFIX = 'media:'

const MEDIA_ID_PATTERN = /^media:([a-zA-Z0-9_-]+)$/
const MEDIA_REF_GLOBAL_PATTERN = /media:([a-zA-Z0-9_-]+)/g
const MIN_IMAGE_WIDTH = 60
const MAX_IMAGE_WIDTH = 1600

export function isMediaUrl(url: string): boolean {
  return MEDIA_ID_PATTERN.test(url.trim())
}

export function parseMediaAssetId(url: string): string | null {
  const match = url.trim().match(MEDIA_ID_PATTERN)
  return match ? match[1] : null
}

export function makeMediaUrl(id: string): string {
  return `${MEDIA_URL_PREFIX}${id}`
}

export function isSafeImageUrl(url: string): boolean {
  const trimmed = url.trim()
  const lower = trimmed.toLowerCase()
  return (
    isMediaUrl(trimmed) ||
    lower.startsWith('https://') ||
    lower.startsWith('http://')
  )
}

export function extractMediaAssetIds(text: string): string[] {
  if (!text) return []
  const ids = new Set<string>()
  for (const match of text.matchAll(MEDIA_REF_GLOBAL_PATTERN)) {
    if (match[1]) ids.add(match[1])
  }
  return [...ids]
}

export function collectReferencedMediaIds(
  rems: Rem[],
  cards: Card[] = [],
): Set<string> {
  const ids = new Set<string>()

  for (const rem of rems) {
    if (rem.purgedAt != null) continue
    for (const id of extractMediaAssetIds(rem.content ?? '')) {
      ids.add(id)
    }
    if (rem.table) {
      for (const row of rem.table.rows) {
        if (row.label) {
          for (const id of extractMediaAssetIds(row.label)) {
            ids.add(id)
          }
        }
        for (const col of rem.table.columns) {
          const val = row.cells[col.id]?.value ?? ''
          if (!val) continue
          for (const id of extractMediaAssetIds(val)) {
            ids.add(id)
          }
        }
      }
    }
    const occlusionSrc = rem.occlusion?.imageSrc
    if (occlusionSrc) {
      const parsed = parseMediaAssetId(occlusionSrc)
      if (parsed) ids.add(parsed)
    }
  }

  for (const card of cards) {
    if (card.purgedAt != null) continue
    for (const id of extractMediaAssetIds(card.prompt ?? '')) {
      ids.add(id)
    }
    for (const id of extractMediaAssetIds(card.answer ?? '')) {
      ids.add(id)
    }
    const occlusionSrc = card.occlusion?.imageSrc
    if (occlusionSrc) {
      const parsed = parseMediaAssetId(occlusionSrc)
      if (parsed) ids.add(parsed)
    }
  }

  return ids
}

export function clampImageWidth(width: number | null | undefined): number | null {
  if (typeof width !== 'number' || !Number.isFinite(width)) return null
  return Math.max(MIN_IMAGE_WIDTH, Math.min(MAX_IMAGE_WIDTH, Math.round(width)))
}

export function parseImageAltAndWidth(rawAlt: string): {
  alt: string
  width: number | null
} {
  const match = rawAlt.match(/^(.*)\|(\d{2,4})$/)
  if (!match) {
    return { alt: rawAlt, width: null }
  }
  const parsed = Number.parseInt(match[2], 10)
  return {
    alt: match[1].trim(),
    width: clampImageWidth(parsed),
  }
}

export function formatImageAltAndWidth(
  alt: string,
  width?: number | null,
): string {
  const cleanAlt = alt.replace(/[[\]\n\r]/g, ' ').trim()
  const clamped = clampImageWidth(width)
  if (clamped !== null) {
    return cleanAlt ? `${cleanAlt}|${clamped}` : `|${clamped}`
  }
  return cleanAlt
}

async function readBlobBytes(blob: Blob): Promise<Uint8Array> {
  if (typeof blob.arrayBuffer === 'function') {
    return new Uint8Array(await blob.arrayBuffer())
  }
  if (typeof Response !== 'undefined') {
    return new Uint8Array(await new Response(blob).arrayBuffer())
  }
  return new Uint8Array(0)
}

export async function computeContentHashId(blob: Blob): Promise<string> {
  const bytes = await readBlobBytes(blob)
  if (globalThis.crypto?.subtle) {
    try {
      const digestInput = new Uint8Array(bytes.byteLength)
      digestInput.set(bytes)
      const digest = await globalThis.crypto.subtle.digest(
        'SHA-256',
        digestInput,
      )
      const hex = Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('')
      return hex.slice(0, 32)
    } catch {
      // Fallback below
    }
  }

  let h1 = 0x811c9dc5
  let h2 = 0x811c9dc5 ^ 0x9e3779b9
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i]
    h1 ^= b
    h1 = Math.imul(h1, 0x01000193)
    h2 ^= b ^ (i & 0xff)
    h2 = Math.imul(h2, 0x01000193)
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}-${bytes.length.toString(16)}`
}

export async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = await readBlobBytes(blob)
  const chunkSize = 0x8000
  const chunks: string[] = []
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, i + chunkSize)
    let str = ''
    for (let j = 0; j < sub.length; j++) {
      str += String.fromCharCode(sub[j])
    }
    chunks.push(str)
  }
  return btoa(chunks.join(''))
}

export function base64ToBlob(base64: string, mimeType: string): Blob {
  const binary = atob(base64.replace(/\s+/g, ''))
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return new Blob([bytes], { type: mimeType || 'application/octet-stream' })
}

export async function compressImageFile(
  file: File | Blob,
  opts: { maxDimension?: number; quality?: number } = {},
): Promise<{
  blob: Blob
  mimeType: string
  width: number | null
  height: number | null
}> {
  const maxDim = opts.maxDimension ?? 1600
  const quality = opts.quality ?? 0.82
  const mimeType = file.type || 'image/png'

  if (mimeType === 'image/svg+xml' || mimeType === 'image/gif') {
    return { blob: file, mimeType, width: null, height: null }
  }

  if (
    typeof document === 'undefined' ||
    typeof URL === 'undefined' ||
    typeof URL.createObjectURL !== 'function'
  ) {
    return { blob: file, mimeType, width: null, height: null }
  }

  let objectUrl: string | null = null
  try {
    let sourceWidth = 0
    let sourceHeight = 0
    let drawSource: CanvasImageSource | null = null

    if (typeof createImageBitmap === 'function') {
      try {
        const bitmap = await createImageBitmap(file)
        sourceWidth = bitmap.width
        sourceHeight = bitmap.height
        drawSource = bitmap
      } catch {
        drawSource = null
      }
    }

    if (!drawSource && typeof Image !== 'undefined') {
      objectUrl = URL.createObjectURL(file)
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image()
        el.onload = () => resolve(el)
        el.onerror = () => reject(new Error('Image decode failed'))
        el.src = objectUrl!
      })
      sourceWidth = img.naturalWidth || img.width
      sourceHeight = img.naturalHeight || img.height
      drawSource = img
    }

    if (!drawSource || sourceWidth <= 0 || sourceHeight <= 0) {
      return { blob: file, mimeType, width: null, height: null }
    }

    const scale = Math.min(1, maxDim / Math.max(sourceWidth, sourceHeight))
    const targetW = Math.max(1, Math.round(sourceWidth * scale))
    const targetH = Math.max(1, Math.round(sourceHeight * scale))

    const canvas = document.createElement('canvas')
    canvas.width = targetW
    canvas.height = targetH
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      return { blob: file, mimeType, width: sourceWidth, height: sourceHeight }
    }
    ctx.drawImage(drawSource, 0, 0, targetW, targetH)

    if ('close' in drawSource && typeof drawSource.close === 'function') {
      drawSource.close()
    }

    const outType = mimeType === 'image/png' ? 'image/webp' : mimeType
    const encoded = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((b) => resolve(b), outType, quality)
    })

    if (encoded && encoded.size > 0 && (scale < 1 || encoded.size < file.size)) {
      return {
        blob: encoded,
        mimeType: encoded.type || outType,
        width: targetW,
        height: targetH,
      }
    }

    return {
      blob: file,
      mimeType,
      width: sourceWidth,
      height: sourceHeight,
    }
  } catch {
    return { blob: file, mimeType, width: null, height: null }
  } finally {
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl)
    }
  }
}
