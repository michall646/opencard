import { db } from '@/db/database'
import {
  base64ToBlob,
  blobToBase64,
  compressImageFile,
  computeContentHashId,
  extractMediaAssetIds,
  parseMediaAssetId,
} from '@/lib/media'
import { toUserFriendlyStorageError } from '@/lib/storageHealth'
import type {
  Card,
  MediaAsset,
  Rem,
  SerializedMediaAsset,
} from '@/types/domain'

const objectUrlCache = new Map<string, string>()

export async function saveImageFile(
  file: File | Blob,
  opts: { compress?: boolean } = {},
): Promise<MediaAsset> {
  const shouldCompress = opts.compress ?? true
  const processed = shouldCompress
    ? await compressImageFile(file)
    : {
        blob: file,
        mimeType: file.type || 'image/png',
        width: null,
        height: null,
      }

  const id = await computeContentHashId(processed.blob)
  const existing = await db.mediaAssets.get(id)
  if (existing) {
    return existing
  }

  const asset: MediaAsset = {
    id,
    mimeType: processed.mimeType,
    blob: processed.blob,
    size: processed.blob.size,
    width: processed.width,
    height: processed.height,
    createdAt: Date.now(),
  }
  try {
    await db.mediaAssets.put(asset)
  } catch (err) {
    throw toUserFriendlyStorageError(err, 'image')
  }
  return asset
}

export async function getMediaAsset(
  id: string,
): Promise<MediaAsset | undefined> {
  return db.mediaAssets.get(id)
}

export async function getMediaObjectUrl(id: string): Promise<string | null> {
  const cached = objectUrlCache.get(id)
  if (cached) return cached

  const asset = await db.mediaAssets.get(id)
  if (!asset) return null

  if (
    typeof URL !== 'undefined' &&
    typeof URL.createObjectURL === 'function'
  ) {
    const url = URL.createObjectURL(asset.blob)
    objectUrlCache.set(id, url)
    return url
  }

  const b64 = await blobToBase64(asset.blob)
  const dataUrl = `data:${asset.mimeType};base64,${b64}`
  objectUrlCache.set(id, dataUrl)
  return dataUrl
}

export function revokeMediaObjectUrl(id: string): void {
  const cached = objectUrlCache.get(id)
  if (!cached) return
  if (
    cached.startsWith('blob:') &&
    typeof URL !== 'undefined' &&
    typeof URL.revokeObjectURL === 'function'
  ) {
    URL.revokeObjectURL(cached)
  }
  objectUrlCache.delete(id)
}

export function collectReferencedMediaIds(
  rems: Rem[],
  cards: Card[] = [],
): Set<string> {
  const ids = new Set<string>()

  for (const rem of rems) {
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
    const occlusionSrc = (
      rem as Rem & { occlusion?: { imageSrc?: string } | null }
    ).occlusion?.imageSrc
    if (occlusionSrc) {
      const parsed = parseMediaAssetId(occlusionSrc)
      if (parsed) ids.add(parsed)
    }
  }

  for (const card of cards) {
    for (const id of extractMediaAssetIds(card.prompt ?? '')) {
      ids.add(id)
    }
    for (const id of extractMediaAssetIds(card.answer ?? '')) {
      ids.add(id)
    }
    const occlusionSrc = (
      card as Card & { occlusion?: { imageSrc?: string } | null }
    ).occlusion?.imageSrc
    if (occlusionSrc) {
      const parsed = parseMediaAssetId(occlusionSrc)
      if (parsed) ids.add(parsed)
    }
  }

  return ids
}

export async function serializeMediaAssetsByIds(
  ids: Iterable<string>,
): Promise<SerializedMediaAsset[]> {
  const uniqueIds = [...new Set(ids)]
  if (uniqueIds.length === 0) return []
  const assets = await db.mediaAssets.bulkGet(uniqueIds)
  const out: SerializedMediaAsset[] = []

  for (const asset of assets) {
    if (!asset) continue
    const dataBase64 = await blobToBase64(asset.blob)
    out.push({
      id: asset.id,
      mimeType: asset.mimeType,
      dataBase64,
      size: asset.size,
      width: asset.width,
      height: asset.height,
      createdAt: asset.createdAt,
    })
  }
  return out
}

export async function exportReferencedMediaAssets(
  rems: Rem[],
  cards: Card[] = [],
): Promise<SerializedMediaAsset[]> {
  const refIds = collectReferencedMediaIds(rems, cards)
  return serializeMediaAssetsByIds(refIds)
}

export async function importSerializedMediaAssets(
  assets: SerializedMediaAsset[],
): Promise<number> {
  if (!assets || assets.length === 0) return 0
  const existing = await db.mediaAssets.bulkGet(assets.map((a) => a.id))
  const toPut: MediaAsset[] = []

  for (let i = 0; i < assets.length; i++) {
    const item = assets[i]
    if (!item?.id || !item.dataBase64 || existing[i]) continue
    const blob = base64ToBlob(item.dataBase64, item.mimeType)
    toPut.push({
      id: item.id,
      mimeType: item.mimeType || 'image/png',
      blob,
      size: item.size || blob.size,
      width: item.width ?? null,
      height: item.height ?? null,
      createdAt: item.createdAt || Date.now(),
    })
  }

  if (toPut.length > 0) {
    try {
      await db.mediaAssets.bulkPut(toPut)
    } catch (err) {
      throw toUserFriendlyStorageError(err, 'import')
    }
  }
  return toPut.length
}

export async function garbageCollectOrphanedMedia(): Promise<number> {
  const [allRems, allCards, allAssets] = await Promise.all([
    db.rems.toArray(),
    db.cards.toArray(),
    db.mediaAssets.toArray(),
  ])
  if (allAssets.length === 0) return 0

  const referenced = collectReferencedMediaIds(allRems, allCards)
  const orphanIds = allAssets
    .filter((asset) => !referenced.has(asset.id))
    .map((asset) => asset.id)

  if (orphanIds.length === 0) return 0

  await db.mediaAssets.bulkDelete(orphanIds)
  for (const id of orphanIds) {
    revokeMediaObjectUrl(id)
  }
  return orphanIds.length
}
