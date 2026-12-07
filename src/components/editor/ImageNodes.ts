import { mergeAttributes, Node } from '@tiptap/core'
import { ReactNodeViewRenderer } from '@tiptap/react'
import {
  ImageBlockView,
  ImageInlineView,
} from '@/components/editor/ImageNodeViews'

function shouldStopImageEvent({ event }: { event: Event }): boolean {
  const target = event.target as HTMLElement | null
  if (!target) return false
  return Boolean(target.closest('input, button, [data-image-controls]'))
}

export const ImageBlockNode = Node.create({
  name: 'imageBlock',
  group: 'blockContent',
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      src: {
        default: '',
        parseHTML: (el) => (el as HTMLElement).getAttribute('data-src') ?? '',
        renderHTML: (attrs) => ({
          'data-src': String(attrs.src ?? ''),
        }),
      },
      alt: {
        default: '',
        parseHTML: (el) => (el as HTMLElement).getAttribute('data-alt') ?? '',
        renderHTML: (attrs) => ({
          'data-alt': String(attrs.alt ?? ''),
        }),
      },
      width: {
        default: null,
        parseHTML: (el) => {
          const raw = (el as HTMLElement).getAttribute('data-width')
          if (!raw) return null
          const parsed = Number.parseInt(raw, 10)
          return Number.isFinite(parsed) ? parsed : null
        },
        renderHTML: (attrs) =>
          typeof attrs.width === 'number'
            ? { 'data-width': String(attrs.width) }
            : {},
      },
    }
  },

  parseHTML() {
    return [{ tag: 'div[data-image-block]' }]
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-image-block': '' })]
  },

  addNodeView() {
    return ReactNodeViewRenderer(ImageBlockView, {
      stopEvent: shouldStopImageEvent,
      ignoreMutation: () => true,
    })
  },
})

export const ImageInlineNode = Node.create({
  name: 'imageInline',
  inline: true,
  group: 'inline',
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      src: {
        default: '',
        parseHTML: (el) => (el as HTMLElement).getAttribute('data-src') ?? '',
        renderHTML: (attrs) => ({
          'data-src': String(attrs.src ?? ''),
        }),
      },
      alt: {
        default: '',
        parseHTML: (el) => (el as HTMLElement).getAttribute('data-alt') ?? '',
        renderHTML: (attrs) => ({
          'data-alt': String(attrs.alt ?? ''),
        }),
      },
      width: {
        default: null,
        parseHTML: (el) => {
          const raw = (el as HTMLElement).getAttribute('data-width')
          if (!raw) return null
          const parsed = Number.parseInt(raw, 10)
          return Number.isFinite(parsed) ? parsed : null
        },
        renderHTML: (attrs) =>
          typeof attrs.width === 'number'
            ? { 'data-width': String(attrs.width) }
            : {},
      },
    }
  },

  parseHTML() {
    return [{ tag: 'span[data-image-inline]' }]
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'span',
      mergeAttributes(HTMLAttributes, { 'data-image-inline': '' }),
    ]
  },

  addNodeView() {
    return ReactNodeViewRenderer(ImageInlineView, {
      as: 'span',
      className: 'inline',
      stopEvent: shouldStopImageEvent,
      ignoreMutation: () => true,
    })
  },
})
