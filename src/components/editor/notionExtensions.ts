import Blockquote from '@tiptap/extension-blockquote'
import CodeBlock from '@tiptap/extension-code-block'
import Heading from '@tiptap/extension-heading'
import HorizontalRule from '@tiptap/extension-horizontal-rule'
import Paragraph from '@tiptap/extension-paragraph'
import Placeholder from '@tiptap/extension-placeholder'
import StarterKit from '@tiptap/starter-kit'
import { BulletTodoNode } from '@/components/editor/BulletTodoNode'
import { CardDelimiterNode } from '@/components/editor/CardDelimiterNode'
import { ClozeMark } from '@/components/editor/ClozeMark'
import { ColorHighlightMark } from '@/components/editor/ColorHighlightMark'
import { HashTagPlugin } from '@/components/editor/HashTagPlugin'
import { ImageBlockNode, ImageInlineNode } from '@/components/editor/ImageNodes'
import { MathBlockNode, MathInlineNode } from '@/components/editor/MathNodes'
import { PortalBlockNode } from '@/components/editor/PortalBlockNode'
import { TableBlockNode } from '@/components/editor/TableBlockNode'
import {
  NotionDoc,
  OutlinerExtension,
  RemBlockNode,
  RemGroupNode,
} from '@/components/editor/RemBlockNode'
import { WikiLinkNode } from '@/components/editor/WikiLinkNode'

const RemParagraph = Paragraph.extend({
  group: 'blockContent',
})

const RemHeading = Heading.extend({
  group: 'blockContent',
}).configure({
  levels: [1, 2, 3],
})

const RemBlockquote = Blockquote.extend({
  group: 'blockContent',
  content: 'paragraph',
})

const RemCodeBlock = CodeBlock.extend({
  group: 'blockContent',
})

const RemHorizontalRule = HorizontalRule.extend({
  group: 'blockContent',
})

export function createNotionExtensions() {
  return [
    NotionDoc,
    RemBlockNode,
    RemGroupNode,
    StarterKit.configure({
      document: false,
      paragraph: false,
      heading: false,
      blockquote: false,
      codeBlock: false,
      horizontalRule: false,
      bulletList: false,
      orderedList: false,
      listItem: false,
      listKeymap: false,
      trailingNode: false,
      link: {
        openOnClick: false,
        autolink: true,
        linkOnPaste: true,
        HTMLAttributes: {
          rel: 'noopener noreferrer',
          target: '_blank',
          class:
            'text-sky-500 dark:text-sky-400 underline underline-offset-2 hover:text-sky-300 cursor-pointer',
        },
      },
      code: {
        HTMLAttributes: {
          class:
            'rounded bg-muted px-1.5 py-0.5 font-mono text-[0.85em] text-foreground border border-border/50',
        },
      },
    }),
    RemParagraph,
    RemHeading,
    RemBlockquote,
    RemCodeBlock,
    RemHorizontalRule,
    BulletTodoNode,
    PortalBlockNode,
    MathBlockNode,
    MathInlineNode,
    ImageBlockNode,
    ImageInlineNode,
    TableBlockNode,
    CardDelimiterNode,
    WikiLinkNode,
    ClozeMark,
    ColorHighlightMark.configure({ multicolor: true }),
    HashTagPlugin,
    OutlinerExtension,
    Placeholder.configure({
      placeholder: ({ node }) => {
        if (node.type.name === 'heading') return 'Heading...'
        if (node.type.name === 'paragraph') {
          return "Type '/' for commands, [[ to link, or :: for flashcards"
        }
        return ''
      },
      showOnlyCurrent: true,
      includeChildren: true,
    }),
  ]
}
