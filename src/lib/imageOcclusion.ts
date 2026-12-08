import type { ParsedCardSpec } from '@/lib/cardParser'
import type {
  ImageOcclusionData,
  OcclusionMask,
  Rem,
} from '@/types/domain'

const MIN_MASK_SIZE = 0.01

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.max(0, Math.min(1, value))
}

export function normalizeOcclusionMask(
  mask: OcclusionMask,
): OcclusionMask | null {
  const x = clamp01(mask.x)
  const y = clamp01(mask.y)
  const width = Math.max(0, Math.min(1 - x, Number.isFinite(mask.width) ? mask.width : 0))
  const height = Math.max(0, Math.min(1 - y, Number.isFinite(mask.height) ? mask.height : 0))

  if (width < MIN_MASK_SIZE || height < MIN_MASK_SIZE) {
    return null
  }

  const groupIndex =
    Number.isFinite(mask.groupIndex) && mask.groupIndex >= 1
      ? Math.floor(mask.groupIndex)
      : 1

  const label = mask.label?.trim()
  return {
    id: mask.id,
    groupIndex,
    x: Number(x.toFixed(6)),
    y: Number(y.toFixed(6)),
    width: Number(width.toFixed(6)),
    height: Number(height.toFixed(6)),
    ...(label ? { label } : {}),
  }
}

export function normalizeOcclusionData(
  data: ImageOcclusionData,
): ImageOcclusionData {
  const masks: OcclusionMask[] = []
  for (const raw of data.masks) {
    const norm = normalizeOcclusionMask(raw)
    if (norm) masks.push(norm)
  }

  const alt = data.imageAlt?.trim()
  return {
    imageSrc: data.imageSrc.trim(),
    ...(alt ? { imageAlt: alt } : {}),
    mode:
      data.mode === 'hide_one_guess_one'
        ? 'hide_one_guess_one'
        : 'hide_all_guess_one',
    masks,
  }
}

export function buildOcclusionCardSpecs(rem: Rem): ParsedCardSpec[] {
  if (rem.deletedAt !== null || !rem.occlusion) return []
  const norm = normalizeOcclusionData(rem.occlusion)
  if (!norm.imageSrc || norm.masks.length === 0) return []

  const grouped = new Map<number, OcclusionMask[]>()
  for (const mask of norm.masks) {
    const list = grouped.get(mask.groupIndex) ?? []
    list.push(mask)
    grouped.set(mask.groupIndex, list)
  }

  const sortedGroups = [...grouped.entries()].sort((a, b) => a[0] - b[0])
  const title = norm.imageAlt || 'Image Occlusion'

  return sortedGroups.map(([groupIndex, groupMasks]) => {
    const labels = groupMasks
      .map((m) => m.label?.trim())
      .filter((l): l is string => Boolean(l))

    return {
      cardType: 'image_occlusion',
      direction: 'forward',
      clozeIndex: groupIndex,
      prompt: `${title} (c${groupIndex})`,
      answer: labels.length > 0 ? labels.join(', ') : `Region c${groupIndex}`,
      occlusion: {
        imageSrc: norm.imageSrc,
        mode: norm.mode,
        masks: norm.masks,
        targetGroupIndex: groupIndex,
      },
    }
  })
}

export function formatOcclusionBadgeLabel(
  occlusionCards: Array<{ suspended: boolean }>,
  compact = false,
): {
  total: number
  active: number
  disabled: number
  allDisabled: boolean
  someDisabled: boolean
  text: string
} {
  const total = occlusionCards.length
  const disabled = occlusionCards.filter((c) => c.suspended).length
  const active = total - disabled
  const allDisabled = total > 0 && active === 0
  const someDisabled = disabled > 0 && active > 0
  const unit = total === 1 ? 'group' : 'groups'

  let text: string
  if (allDisabled) {
    text = compact
      ? `${total} ${unit} (off)`
      : `${total} occlusion ${unit} (disabled)`
  } else if (someDisabled) {
    text = compact
      ? `${active}/${total} active`
      : `${active}/${total} occlusion groups active`
  } else {
    text = compact ? `${total} ${unit}` : `${total} occlusion ${unit}`
  }

  return { total, active, disabled, allDisabled, someDisabled, text }
}
