import { useState } from 'react'
import { NodeViewWrapper, type NodeViewProps } from '@tiptap/react'
import { Check, Pencil, Scan, Trash2 } from 'lucide-react'
import { useEditorHost } from '@/components/editor/useEditorHost'
import { LocalImage } from '@/components/LocalImage'
import { clampImageWidth } from '@/lib/media'
import { cn } from '@/lib/utils'

function findAncestorRemId(props: NodeViewProps): string | null {
  const pos = props.getPos()
  if (typeof pos !== 'number') return null
  const $pos = props.editor.state.doc.resolve(pos)
  for (let d = $pos.depth; d >= 1; d--) {
    const ancestor = $pos.node(d)
    if (
      ancestor.type.name === 'remBlock' &&
      typeof ancestor.attrs.id === 'string'
    ) {
      return ancestor.attrs.id
    }
  }
  return null
}

const WIDTH_PRESETS: Array<{ label: string; width: number | null }> = [
  { label: 'S', width: 280 },
  { label: 'M', width: 480 },
  { label: 'L', width: 720 },
  { label: 'Full', width: null },
]

export function ImageBlockView(props: NodeViewProps) {
  const host = useEditorHost()
  const remId = findAncestorRemId(props)
  const src = String(props.node.attrs.src ?? '')
  const alt = String(props.node.attrs.alt ?? '')
  const width =
    typeof props.node.attrs.width === 'number' ? props.node.attrs.width : null

  const occlusionCards = remId
    ? (host.cardsByRem.get(remId) ?? []).filter(
        (c) => c.cardType === 'image_occlusion' && c.deletedAt === null,
      )
    : []

  const [editingAlt, setEditingAlt] = useState(false)
  const [altDraft, setAltDraft] = useState(alt)

  function saveAlt() {
    const clean = altDraft.trim()
    if (clean !== alt) {
      props.updateAttributes({ alt: clean })
    }
    setEditingAlt(false)
  }

  return (
    <NodeViewWrapper contentEditable={false} className="my-1.5 select-none">
      <div
        data-image-block-node=""
        className={cn(
          'group/img relative inline-block max-w-full rounded-lg transition-shadow',
          props.selected && 'ring-2 ring-primary/60',
        )}
      >
        <LocalImage src={src} alt={alt} width={width} zoomable />

        <div
          data-image-controls=""
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          className="absolute top-2 right-2 flex items-center gap-0.5 rounded-lg border bg-popover/95 px-1 py-0.5 text-[11px] text-popover-foreground shadow-md opacity-0 group-hover/img:opacity-100 focus-within:opacity-100 transition-opacity"
        >
          {WIDTH_PRESETS.map((preset) => {
            const active =
              (preset.width === null && width === null) ||
              preset.width === width
            return (
              <button
                key={preset.label}
                type="button"
                title={`Width: ${preset.label}`}
                onClick={() =>
                  props.updateAttributes({
                    width:
                      preset.width === null
                        ? null
                        : clampImageWidth(preset.width),
                  })
                }
                className={cn(
                  'rounded px-1.5 py-0.5 font-medium cursor-pointer transition-colors',
                  active
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:bg-accent hover:text-foreground',
                )}
              >
                {preset.label}
              </button>
            )
          })}

          <div className="h-3.5 w-px bg-border mx-0.5" />

          {remId && host.onOpenOcclusionEditor && (
            <button
              type="button"
              title="Create or edit image occlusion masks"
              aria-label="Occlude image"
              onClick={() => host.onOpenOcclusionEditor?.(remId, src, alt)}
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-medium text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
            >
              <Scan className="size-3" />
              <span>Occlude</span>
            </button>
          )}

          <button
            type="button"
            title="Edit caption / alt text"
            aria-label="Edit caption"
            onClick={() => {
              setAltDraft(alt)
              setEditingAlt((v) => !v)
            }}
            className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
          >
            <Pencil className="size-3" />
          </button>

          <button
            type="button"
            title="Remove image"
            aria-label="Remove image"
            onClick={() => props.deleteNode()}
            className="rounded p-1 text-muted-foreground hover:bg-destructive/15 hover:text-destructive cursor-pointer"
          >
            <Trash2 className="size-3" />
          </button>
        </div>

        {editingAlt ? (
          <div
            data-image-controls=""
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            className="mt-1.5 flex items-center gap-1.5"
          >
            <input
              autoFocus
              value={altDraft}
              onChange={(e) => setAltDraft(e.target.value)}
              onKeyDown={(e) => {
                e.stopPropagation()
                if (e.key === 'Enter') {
                  e.preventDefault()
                  saveAlt()
                } else if (e.key === 'Escape') {
                  e.preventDefault()
                  setEditingAlt(false)
                }
              }}
              placeholder="Image caption / alt text..."
              className="flex-1 rounded-md border bg-background px-2 py-1 text-xs outline-none focus:ring-2 focus:ring-ring"
            />
            <button
              type="button"
              onClick={saveAlt}
              className="inline-flex items-center gap-1 rounded-md bg-primary px-2 py-1 text-xs font-medium text-primary-foreground cursor-pointer"
            >
              <Check className="size-3" />
              <span>Save</span>
            </button>
          </div>
        ) : (
          (alt || occlusionCards.length > 0) && (
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              {alt && <span>{alt}</span>}
              {occlusionCards.length > 0 && remId && (
                <button
                  type="button"
                  data-image-controls=""
                  onClick={() =>
                    host.onOpenOcclusionEditor?.(remId, src, alt)
                  }
                  className="inline-flex items-center gap-1 rounded border border-primary/35 bg-primary/10 px-1.5 py-0.5 text-[11px] font-medium text-primary hover:bg-primary/20 cursor-pointer"
                >
                  <Scan className="size-3" />
                  <span>
                    {occlusionCards.length}{' '}
                    {occlusionCards.length === 1
                      ? 'occlusion card'
                      : 'occlusion cards'}
                  </span>
                </button>
              )}
            </div>
          )
        )}
      </div>
    </NodeViewWrapper>
  )
}

export function ImageInlineView(props: NodeViewProps) {
  const host = useEditorHost()
  const remId = findAncestorRemId(props)
  const src = String(props.node.attrs.src ?? '')
  const alt = String(props.node.attrs.alt ?? '')
  const width =
    typeof props.node.attrs.width === 'number' ? props.node.attrs.width : null

  return (
    <NodeViewWrapper
      as="span"
      className="group/img relative inline-flex align-middle mx-1 select-none"
    >
      <span
        data-image-inline-node=""
        className={cn(
          'relative inline-flex items-center rounded-md',
          props.selected && 'ring-2 ring-primary/60',
        )}
      >
        <LocalImage src={src} alt={alt} width={width} compact zoomable />
        {remId && host.onOpenOcclusionEditor && (
          <button
            type="button"
            data-image-controls=""
            title="Occlude image"
            aria-label="Occlude inline image"
            onMouseDown={(e) => {
              e.preventDefault()
              e.stopPropagation()
            }}
            onClick={(e) => {
              e.preventDefault()
              e.stopPropagation()
              host.onOpenOcclusionEditor?.(remId, src, alt)
            }}
            className="ml-1 rounded p-0.5 text-muted-foreground opacity-0 group-hover/img:opacity-100 hover:text-primary cursor-pointer transition-opacity"
          >
            <Scan className="size-3" />
          </button>
        )}
        <button
          type="button"
          data-image-controls=""
          title="Remove image"
          aria-label="Remove inline image"
          onMouseDown={(e) => {
            e.preventDefault()
            e.stopPropagation()
          }}
          onClick={(e) => {
            e.preventDefault()
            e.stopPropagation()
            props.deleteNode()
          }}
          className="ml-1 rounded p-0.5 text-muted-foreground opacity-0 group-hover/img:opacity-100 hover:text-destructive cursor-pointer transition-opacity"
        >
          <Trash2 className="size-3" />
        </button>
      </span>
    </NodeViewWrapper>
  )
}
