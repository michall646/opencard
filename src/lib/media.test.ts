import { describe, expect, it } from 'vitest'
import {
  base64ToBlob,
  blobToBase64,
  computeContentHashId,
  extractMediaAssetIds,
  formatImageAltAndWidth,
  isSafeImageUrl,
  makeMediaUrl,
  parseImageAltAndWidth,
  parseMediaAssetId,
} from '@/lib/media'

describe('media helpers', () => {
  it('validates media URLs and safe image URLs', () => {
    const url = makeMediaUrl('abc123_def')
    expect(url).toBe('media:abc123_def')
    expect(parseMediaAssetId(url)).toBe('abc123_def')
    expect(isSafeImageUrl(url)).toBe(true)
    expect(isSafeImageUrl('https://example.com/a.png')).toBe(true)
    expect(isSafeImageUrl('javascript:alert(1)')).toBe(false)
    expect(isSafeImageUrl('data:text/html,<script>')).toBe(false)
  })

  it('extracts unique media asset IDs from text', () => {
    const ids = extractMediaAssetIds(
      'Compare ![a](media:img_1) and ![b](media:img_2) and ![a2](media:img_1)',
    )
    expect(ids).toEqual(['img_1', 'img_2'])
  })

  it('parses and formats alt text and clamped width', () => {
    expect(parseImageAltAndWidth('Neuron diagram|320')).toEqual({
      alt: 'Neuron diagram',
      width: 320,
    })
    expect(parseImageAltAndWidth('Just caption')).toEqual({
      alt: 'Just caption',
      width: null,
    })
    expect(formatImageAltAndWidth('Neuron', 480)).toBe('Neuron|480')
    expect(formatImageAltAndWidth('Neuron', 10)).toBe('Neuron|60')
    expect(formatImageAltAndWidth('Neuron', null)).toBe('Neuron')
  })

  it('computes deterministic content hash IDs and round-trips base64 blobs', async () => {
    const bytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3])
    const blob = new Blob([bytes], { type: 'image/png' })
    const id1 = await computeContentHashId(blob)
    const id2 = await computeContentHashId(new Blob([bytes], { type: 'image/png' }))
    expect(id1).toBe(id2)
    expect(id1.length).toBeGreaterThanOrEqual(8)

    const b64 = await blobToBase64(blob)
    const restored = base64ToBlob(b64, 'image/png')
    expect(restored.size).toBe(blob.size)
    expect(restored.type).toBe('image/png')
  })
})
