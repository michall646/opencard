import type { JSONContent } from '@tiptap/core'
import {
  extractEditorCardDelimiter,
  isChildCardOperator,
  type CardOperator,
} from '@/lib/cardParser'
import { formatInlineHighlight } from '@/lib/highlights'
import { formatImageAltAndWidth } from '@/lib/media'
import {
  parseBulletBlock,
  parseInlineMarkdown,
  type InlineNode,
} from '@/lib/markdownParser'
import { getTableContentSummary } from '@/lib/tableData'
import { compareOrderKeys } from '@/lib/tree'
import type { HighlightColor, Rem, RemTableData } from '@/types/domain'

type MarkJSON = NonNullable<JSONContent['marks']>[number]

export interface FlattenedTipTapRem {
  id: string
  parentId: string
  content: string
  collapsed: boolean
  highlightColor: HighlightColor | null
  portalTargetId: string | null
  type: 'bullet' | 'portal'
  table?: RemTableData | null
}

function parseClozeIndex(raw: string): number {
  const m = raw.match(/^\{\{c(\d+)::/)
  return m ? Number.parseInt(m[1], 10) : 1
}

function pushTextWithBreaks(
  out: JSONContent[],
  text: string,
  marks: MarkJSON[],
) {
  const lines = text.split('\n')
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].length > 0) {
      out.push(
        marks.length > 0
          ? { type: 'text', text: lines[i], marks: [...marks] }
          : { type: 'text', text: lines[i] },
      )
    }
    if (i < lines.length - 1) {
      out.push({ type: 'hardBreak' })
    }
  }
}

function inlineNodesToTipTap(
  nodes: InlineNode[],
  activeMarks: MarkJSON[] = [],
): JSONContent[] {
  const out: JSONContent[] = []

  for (const node of nodes) {
    switch (node.type) {
      case 'text':
        pushTextWithBreaks(out, node.value, activeMarks)
        break
      case 'tag':
        pushTextWithBreaks(out, `#${node.name}`, activeMarks)
        break
      case 'code':
        pushTextWithBreaks(out, node.value, [
          ...activeMarks,
          { type: 'code' },
        ])
        break
      case 'link':
        pushTextWithBreaks(out, node.label, [
          ...activeMarks,
          { type: 'link', attrs: { href: node.url } },
        ])
        break
      case 'wikilink':
        out.push({
          type: 'wikiLink',
          attrs: { title: node.title },
          ...(activeMarks.length > 0 ? { marks: [...activeMarks] } : {}),
        })
        break
      case 'math_inline':
        out.push({
          type: 'mathInline',
          attrs: { latex: node.value, display: false },
          ...(activeMarks.length > 0 ? { marks: [...activeMarks] } : {}),
        })
        break
      case 'math_display':
        out.push({
          type: 'mathInline',
          attrs: { latex: node.value, display: true },
          ...(activeMarks.length > 0 ? { marks: [...activeMarks] } : {}),
        })
        break
      case 'image':
        out.push({
          type: 'imageInline',
          attrs: {
            src: node.src,
            alt: node.alt,
            width: node.width,
          },
          ...(activeMarks.length > 0 ? { marks: [...activeMarks] } : {}),
        })
        break
      case 'cloze': {
        const clozeIndex = parseClozeIndex(node.raw)
        const innerNodes = parseInlineMarkdown(node.value)
        out.push(
          ...inlineNodesToTipTap(innerNodes, [
            ...activeMarks,
            { type: 'cloze', attrs: { clozeIndex } },
          ]),
        )
        break
      }
      case 'highlight':
        out.push(
          ...inlineNodesToTipTap(node.children, [
            ...activeMarks,
            { type: 'highlight', attrs: { color: node.color } },
          ]),
        )
        break
      case 'bold':
        out.push(
          ...inlineNodesToTipTap(node.children, [
            ...activeMarks,
            { type: 'bold' },
          ]),
        )
        break
      case 'italic':
        out.push(
          ...inlineNodesToTipTap(node.children, [
            ...activeMarks,
            { type: 'italic' },
          ]),
        )
        break
      case 'bolditalic':
        out.push(
          ...inlineNodesToTipTap(node.children, [
            ...activeMarks,
            { type: 'bold' },
            { type: 'italic' },
          ]),
        )
        break
      case 'strike':
        out.push(
          ...inlineNodesToTipTap(node.children, [
            ...activeMarks,
            { type: 'strike' },
          ]),
        )
        break
    }
  }

  return out
}

function inlineTextToTipTap(text: string): JSONContent[] {
  if (!text) return []
  const delim = extractEditorCardDelimiter(text)
  if (!delim) {
    return inlineNodesToTipTap(parseInlineMarkdown(text))
  }
  if (!delim.isMultiline && !delim.right && !text.endsWith(`${delim.operator} `)) {
    return inlineNodesToTipTap(parseInlineMarkdown(text))
  }

  const leftNodes = inlineNodesToTipTap(parseInlineMarkdown(delim.left))
  const delimNode: JSONContent = {
    type: 'cardDelimiter',
    attrs: { operator: delim.operator },
  }
  const rightNodes = delim.right
    ? inlineNodesToTipTap(parseInlineMarkdown(delim.right))
    : []

  return [...leftNodes, delimNode, ...rightNodes]
}

export function remContentToBlockNode(content: string): JSONContent {
  const block = parseBulletBlock(content)

  switch (block.kind) {
    case 'divider':
      return { type: 'horizontalRule' }
    case 'code':
      return {
        type: 'codeBlock',
        attrs: { language: block.language || null },
        content: block.text ? [{ type: 'text', text: block.text }] : [],
      }
    case 'math':
      return {
        type: 'mathBlock',
        attrs: { latex: block.text },
      }
    case 'image':
      return {
        type: 'imageBlock',
        attrs: {
          src: block.src,
          alt: block.alt,
          width: block.width,
        },
      }
    case 'h1':
    case 'h2':
    case 'h3': {
      const level = block.kind === 'h1' ? 1 : block.kind === 'h2' ? 2 : 3
      const inline = inlineTextToTipTap(block.text)
      return {
        type: 'heading',
        attrs: { level },
        ...(inline.length > 0 ? { content: inline } : {}),
      }
    }
    case 'quote': {
      const inline = inlineTextToTipTap(block.text)
      return {
        type: 'blockquote',
        content: [
          {
            type: 'paragraph',
            ...(inline.length > 0 ? { content: inline } : {}),
          },
        ],
      }
    }
    case 'todo': {
      const inline = inlineTextToTipTap(block.text)
      return {
        type: 'bulletTodo',
        attrs: { checked: block.checked },
        ...(inline.length > 0 ? { content: inline } : {}),
      }
    }
    case 'paragraph': {
      const inline = inlineTextToTipTap(block.text)
      return {
        type: 'paragraph',
        ...(inline.length > 0 ? { content: inline } : {}),
      }
    }
  }
}

export function remContentToTipTapDoc(content: string): JSONContent {
  return {
    type: 'doc',
    content: [remContentToBlockNode(content)],
  }
}

function buildSortedDocChildrenMap(allRems: Rem[]): Map<string | null, Rem[]> {
  const map = new Map<string | null, Rem[]>()
  for (const rem of allRems) {
    if (
      rem.deletedAt !== null ||
      (rem.type !== 'bullet' && rem.type !== 'portal')
    ) {
      continue
    }
    const list = map.get(rem.parentId)
    if (list) {
      list.push(rem)
    } else {
      map.set(rem.parentId, [rem])
    }
  }
  for (const list of map.values()) {
    list.sort((a, b) => compareOrderKeys(a.orderKey, b.orderKey))
  }
  return map
}

function remToRemBlockNode(
  childrenByParent: Map<string | null, Rem[]>,
  rem: Rem,
): JSONContent {
  if (rem.type === 'portal') {
    return {
      type: 'remBlock',
      attrs: {
        id: rem.id,
        collapsed: false,
        highlightColor: rem.highlightColor ?? null,
      },
      content: [
        {
          type: 'portalBlock',
          attrs: { targetId: rem.portalTargetId ?? '' },
        },
      ],
    }
  }

  const children = childrenByParent.get(rem.id) ?? []
  const blockContent: JSONContent = rem.table
    ? {
        type: 'tableBlock',
        attrs: { tableData: rem.table },
      }
    : remContentToBlockNode(rem.content)
  const content: JSONContent[] = [blockContent]
  if (children.length > 0) {
    content.push({
      type: 'remGroup',
      content: children.map((child) =>
        remToRemBlockNode(childrenByParent, child),
      ),
    })
  }

  return {
    type: 'remBlock',
    attrs: {
      id: rem.id,
      collapsed: rem.collapsed,
      highlightColor: rem.highlightColor ?? null,
    },
    content,
  }
}

export function buildTipTapDocFromRems(
  allRems: Rem[],
  rootRemId: string,
): JSONContent {
  const childrenByParent = buildSortedDocChildrenMap(allRems)
  const topChildren = childrenByParent.get(rootRemId) ?? []
  if (topChildren.length === 0) {
    return {
      type: 'doc',
      content: [],
    }
  }
  return {
    type: 'doc',
    content: topChildren.map((child) =>
      remToRemBlockNode(childrenByParent, child),
    ),
  }
}

function getMark(node: JSONContent, type: string): MarkJSON | undefined {
  return node.marks?.find((m) => m.type === type)
}

function serializePlainMarks(text: string, marks: MarkJSON[]): string {
  if (!text) return ''
  let out = text

  const hasCode = marks.some((m) => m.type === 'code')
  const hasBold = marks.some((m) => m.type === 'bold')
  const hasItalic = marks.some((m) => m.type === 'italic')
  const hasStrike = marks.some((m) => m.type === 'strike')
  const linkMark = marks.find((m) => m.type === 'link')
  const hlMark = marks.find((m) => m.type === 'highlight')

  if (hasCode) {
    out = `\`${out}\``
  } else {
    if (hasBold && hasItalic) {
      out = `***${out}***`
    } else if (hasBold) {
      out = `**${out}**`
    } else if (hasItalic) {
      out = `*${out}*`
    }
    if (hasStrike) {
      out = `~~${out}~~`
    }
  }

  if (linkMark && typeof linkMark.attrs?.href === 'string') {
    out = `[${out}](${linkMark.attrs.href})`
  }

  if (hlMark) {
    const color = (hlMark.attrs?.color as HighlightColor) ?? 'yellow'
    const leadSpace = out.match(/^\s*/)?.[0] ?? ''
    const trailSpace = out.match(/\s*$/)?.[0] ?? ''
    const core = out.slice(leadSpace.length, out.length - trailSpace.length)
    if (core) {
      out = `${leadSpace}${formatInlineHighlight(core, color)}${trailSpace}`
    }
  }

  return out
}

function serializeInlineAtom(node: JSONContent, marks: MarkJSON[]): string {
  let raw = ''
  if (node.type === 'wikiLink') {
    const title = String(node.attrs?.title ?? '').trim()
    raw = title ? `[[${title}]]` : ''
  } else if (node.type === 'mathInline') {
    const latex = String(node.attrs?.latex ?? '').trim()
    if (!latex) return ''
    raw = node.attrs?.display ? `$$${latex}$$` : `$${latex}$`
  } else if (node.type === 'imageInline') {
    const src = String(node.attrs?.src ?? '').trim()
    if (!src) return ''
    const alt = String(node.attrs?.alt ?? '')
    const width =
      typeof node.attrs?.width === 'number' ? node.attrs.width : null
    raw = `![${formatImageAltAndWidth(alt, width)}](${src})`
  }
  if (!raw) return ''
  const nonCodeMarks = marks.filter((m) => m.type !== 'code')
  return serializePlainMarks(raw, nonCodeMarks)
}

function serializeNonDelimiterRun(nodes: JSONContent[]): string {
  let result = ''
  let i = 0

  while (i < nodes.length) {
    const node = nodes[i]

    if (node.type === 'hardBreak') {
      result += '\n'
      i += 1
      continue
    }

    const clozeMark =
      node.type === 'text' ||
      node.type === 'mathInline' ||
      node.type === 'wikiLink' ||
      node.type === 'imageInline'
        ? getMark(node, 'cloze')
        : undefined
    if (clozeMark) {
      const clozeIdx = Number(clozeMark.attrs?.clozeIndex ?? 1)
      const grouped: string[] = []
      while (i < nodes.length) {
        const cur = nodes[i]
        const curCloze =
          cur.type === 'text' ||
          cur.type === 'mathInline' ||
          cur.type === 'wikiLink' ||
          cur.type === 'imageInline'
            ? getMark(cur, 'cloze')
            : undefined
        if (!curCloze || Number(curCloze.attrs?.clozeIndex ?? 1) !== clozeIdx) {
          break
        }
        const innerMarks = (cur.marks ?? []).filter((m) => m.type !== 'cloze')
        if (cur.type === 'text') {
          grouped.push(serializePlainMarks(cur.text ?? '', innerMarks))
        } else {
          grouped.push(serializeInlineAtom(cur, innerMarks))
        }
        i += 1
      }
      const innerText = grouped.join('')
      if (innerText) {
        result += `{{c${clozeIdx}::${innerText}}}`
      }
      continue
    }

    if (
      node.type === 'wikiLink' ||
      node.type === 'mathInline' ||
      node.type === 'imageInline'
    ) {
      result += serializeInlineAtom(node, node.marks ?? [])
      i += 1
      continue
    }

    if (node.type === 'text') {
      const hlMark = getMark(node, 'highlight')
      if (hlMark && (node.marks?.length ?? 0) > 1) {
        const color = (hlMark.attrs?.color as HighlightColor) ?? 'yellow'
        const grouped: string[] = []
        while (i < nodes.length) {
          const cur = nodes[i]
          const curHl = cur.type === 'text' ? getMark(cur, 'highlight') : undefined
          const curCloze = cur.type === 'text' ? getMark(cur, 'cloze') : undefined
          if (
            curCloze ||
            !curHl ||
            ((curHl.attrs?.color as HighlightColor) ?? 'yellow') !== color
          ) {
            break
          }
          const restMarks = (cur.marks ?? []).filter(
            (m) => m.type !== 'highlight',
          )
          grouped.push(serializePlainMarks(cur.text ?? '', restMarks))
          i += 1
        }
        result += formatInlineHighlight(grouped.join(''), color)
        continue
      }

      result += serializePlainMarks(node.text ?? '', node.marks ?? [])
      i += 1
      continue
    }

    i += 1
  }

  return result
}

export function serializeTipTapInline(nodes: JSONContent[] = []): string {
  const delimIdx = nodes.findIndex((n) => n.type === 'cardDelimiter')
  if (delimIdx === -1) {
    return serializeNonDelimiterRun(nodes)
  }

  const delimNode = nodes[delimIdx]
  const op = (delimNode.attrs?.operator as CardOperator) ?? '::'
  const left = serializeNonDelimiterRun(nodes.slice(0, delimIdx)).trimEnd()
  const right = serializeNonDelimiterRun(nodes.slice(delimIdx + 1)).trimStart()

  if (isChildCardOperator(op)) {
    return right ? `${left} ${op} ${right}` : `${left} ${op}`
  }

  return right ? `${left} ${op} ${right}` : `${left} ${op} `
}

export function serializeBlockNode(node: JSONContent): string {
  switch (node.type) {
    case 'horizontalRule':
      return '---'
    case 'codeBlock': {
      const lang = String(node.attrs?.language ?? '')
      const text = (node.content ?? []).map((c) => c.text ?? '').join('')
      return `\`\`\`${lang}\n${text}\n\`\`\``
    }
    case 'mathBlock': {
      const latex = String(node.attrs?.latex ?? '').trim()
      if (!latex) return '$$\n$$'
      if (latex.includes('\n')) return `$$\n${latex}\n$$`
      return `$$${latex}$$`
    }
    case 'tableBlock': {
      const table = (node.attrs?.tableData as RemTableData | null | undefined) ?? null
      return table ? getTableContentSummary(table) : '[Table: Study Table]'
    }
    case 'imageBlock': {
      const src = String(node.attrs?.src ?? '').trim()
      if (!src) return ''
      const alt = String(node.attrs?.alt ?? '')
      const width =
        typeof node.attrs?.width === 'number' ? node.attrs.width : null
      return `![${formatImageAltAndWidth(alt, width)}](${src})`
    }
    case 'heading': {
      const level = Number(node.attrs?.level ?? 1)
      const prefix = '#'.repeat(Math.max(1, Math.min(3, level)))
      return `${prefix} ${serializeTipTapInline(node.content)}`
    }
    case 'bulletTodo': {
      const checked = Boolean(node.attrs?.checked)
      return `- [${checked ? 'x' : ' '}] ${serializeTipTapInline(node.content)}`
    }
    case 'blockquote': {
      const inner = (node.content ?? [])
        .map((c) => serializeTipTapInline(c.content))
        .join('\n')
      return `> ${inner}`
    }
    default:
      return serializeTipTapInline(node.content)
  }
}

export function tipTapDocToRemContent(doc: JSONContent): string {
  const blocks = doc.content ?? []
  if (blocks.length === 0) return ''
  if (blocks.length === 1) {
    return serializeBlockNode(blocks[0])
  }
  return blocks.map(serializeBlockNode).join('\n')
}

export function flattenTipTapDocToRems(
  doc: JSONContent,
  rootRemId: string,
): FlattenedTipTapRem[] {
  const out: FlattenedTipTapRem[] = []

  function walkBlockList(nodes: JSONContent[] | undefined, parentId: string) {
    if (!nodes) return
    for (const node of nodes) {
      if (node.type !== 'remBlock') continue
      const id = typeof node.attrs?.id === 'string' ? node.attrs.id : ''
      if (!id) continue

      const collapsed = Boolean(node.attrs?.collapsed)
      const highlightColor =
        (node.attrs?.highlightColor as HighlightColor | null | undefined) ?? null
      const children = node.content ?? []
      const bodyNode = children.find((c) => c.type !== 'remGroup')
      const groupNode = children.find((c) => c.type === 'remGroup')

      if (bodyNode?.type === 'portalBlock') {
        const targetId =
          typeof bodyNode.attrs?.targetId === 'string' && bodyNode.attrs.targetId
            ? bodyNode.attrs.targetId
            : null
        out.push({
          id,
          parentId,
          content: '',
          collapsed: false,
          highlightColor,
          portalTargetId: targetId,
          type: 'portal',
        })
      } else {
        const tableData =
          bodyNode?.type === 'tableBlock'
            ? ((bodyNode.attrs?.tableData as RemTableData | null | undefined) ??
              null)
            : null
        out.push({
          id,
          parentId,
          content: bodyNode ? serializeBlockNode(bodyNode) : '',
          collapsed,
          highlightColor,
          portalTargetId: null,
          type: 'bullet',
          ...(tableData ? { table: tableData } : {}),
        })
        if (groupNode?.content) {
          walkBlockList(groupNode.content, id)
        }
      }
    }
  }

  walkBlockList(doc.content, rootRemId)
  return out
}

export function flattenRemsDirectForSignature(
  allRems: Rem[],
  rootRemId: string,
): FlattenedTipTapRem[] {
  const out: FlattenedTipTapRem[] = []
  const childrenByParent = buildSortedDocChildrenMap(allRems)

  function walk(parentId: string) {
    const children = childrenByParent.get(parentId) ?? []
    for (const rem of children) {
      if (rem.type === 'portal') {
        out.push({
          id: rem.id,
          parentId,
          content: '',
          collapsed: false,
          highlightColor: rem.highlightColor ?? null,
          portalTargetId: rem.portalTargetId ?? null,
          type: 'portal',
        })
      } else {
        const tableData = rem.table ?? null
        out.push({
          id: rem.id,
          parentId,
          content: tableData ? getTableContentSummary(tableData) : rem.content,
          collapsed: rem.collapsed,
          highlightColor: rem.highlightColor ?? null,
          portalTargetId: null,
          type: 'bullet',
          ...(tableData ? { table: tableData } : {}),
        })
        walk(rem.id)
      }
    }
  }

  walk(rootRemId)
  return out
}
