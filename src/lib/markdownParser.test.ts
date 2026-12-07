import { describe, expect, it } from 'vitest'
import {
  isSafeLinkUrl,
  parseBulletBlock,
  parseInlineMarkdown,
  setBlockPrefix,
  toggleTodoLine,
} from '@/lib/markdownParser'

describe('markdownParser', () => {
  it('detects headings, todos, quotes, dividers, and fenced code blocks', () => {
    expect(parseBulletBlock('# Title')).toEqual({ kind: 'h1', text: 'Title' })
    expect(parseBulletBlock('## Sub')).toEqual({ kind: 'h2', text: 'Sub' })
    expect(parseBulletBlock('### Detail')).toEqual({ kind: 'h3', text: 'Detail' })
    expect(parseBulletBlock('- [ ] Buy milk')).toEqual({
      kind: 'todo',
      checked: false,
      text: 'Buy milk',
    })
    expect(parseBulletBlock('- [X] Done')).toEqual({
      kind: 'todo',
      checked: true,
      text: 'Done',
    })
    expect(parseBulletBlock('> Notable quote')).toEqual({
      kind: 'quote',
      text: 'Notable quote',
    })
    expect(parseBulletBlock('---')).toEqual({ kind: 'divider', text: '' })
    expect(parseBulletBlock('```ts\nconst x = 1\n```')).toEqual({
      kind: 'code',
      language: 'ts',
      text: 'const x = 1',
    })
  })

  it('toggles todo checkboxes and replaces block prefixes cleanly', () => {
    expect(toggleTodoLine('- [ ] Read ch 1')).toBe('- [x] Read ch 1')
    expect(toggleTodoLine('- [x] Read ch 1')).toBe('- [ ] Read ch 1')
    expect(toggleTodoLine('Plain item')).toBe('- [ ] Plain item')

    expect(setBlockPrefix('## Old Heading', '# ')).toBe('# Old Heading')
    expect(setBlockPrefix('- [x] Task', '> ')).toBe('> Task')
    expect(setBlockPrefix('### Sub', '')).toBe('Sub')
  })

  it('parses inline formatting, colored highlights, clozes, wikilinks, tags, and safe links', () => {
    const nodes = parseInlineMarkdown(
      'See **bold**, *italic*, ~~old~~, `code`, ==yellow==, ==blue:key==, [[Cells]], {{c1::ATP}}, [Docs](https://example.com) #bio',
    )

    expect(nodes.some((n) => n.type === 'bold')).toBe(true)
    expect(nodes.some((n) => n.type === 'italic')).toBe(true)
    expect(nodes.some((n) => n.type === 'strike')).toBe(true)
    expect(nodes.some((n) => n.type === 'code' && n.value === 'code')).toBe(true)
    expect(
      nodes.some((n) => n.type === 'highlight' && n.color === 'yellow'),
    ).toBe(true)
    expect(
      nodes.some((n) => n.type === 'highlight' && n.color === 'blue'),
    ).toBe(true)
    expect(
      nodes.some((n) => n.type === 'wikilink' && n.title === 'Cells'),
    ).toBe(true)
    expect(
      nodes.some((n) => n.type === 'cloze' && n.value === 'ATP'),
    ).toBe(true)
    expect(
      nodes.some(
        (n) =>
          n.type === 'link' &&
          n.label === 'Docs' &&
          n.url === 'https://example.com',
      ),
    ).toBe(true)
    expect(nodes.some((n) => n.type === 'tag' && n.name === 'bio')).toBe(true)
  })

  it('keeps snake_case intact and blocks unsafe javascript: links', () => {
    expect(parseInlineMarkdown('my_variable_name')).toEqual([
      { type: 'text', value: 'my_variable_name', rawStart: 0, rawEnd: 16 },
    ])
    expect(isSafeLinkUrl('javascript:alert(1)')).toBe(false)
    expect(isSafeLinkUrl('https://opencard.dev')).toBe(true)

    const unsafe = parseInlineMarkdown('[click](javascript:alert(1))')
    expect(unsafe.some((n) => n.type === 'link')).toBe(false)
  })

  it('parses swapped bold+highlight closing delimiters cleanly', () => {
    const nodes = parseInlineMarkdown('**==blue:World**==')
    expect(nodes).toHaveLength(1)
    expect(nodes[0].type).toBe('bold')
    if (nodes[0].type === 'bold') {
      expect(nodes[0].children).toHaveLength(1)
      expect(nodes[0].children[0].type).toBe('highlight')
    }
  })

  it('parses inline and display LaTeX without colliding with markdown or currency', () => {
    expect(parseBulletBlock('$$\\sum_{i=1}^n i$$')).toEqual({
      kind: 'math',
      text: '\\sum_{i=1}^n i',
    })
    expect(parseBulletBlock('$$\nx^2 + y^2 = z^2\n$$')).toEqual({
      kind: 'math',
      text: 'x^2 + y^2 = z^2',
    })
    expect(parseBulletBlock('$$a$$ :: $$b$$')).toEqual({
      kind: 'paragraph',
      text: '$$a$$ :: $$b$$',
    })

    const nodes = parseInlineMarkdown(
      'Given $a_1 * b_2 ~ c$ and $$\\frac{1}{2}$$ costing $5 and $10',
    )
    expect(nodes).toContainEqual({
      type: 'math_inline',
      value: 'a_1 * b_2 ~ c',
      rawStart: 6,
      rawEnd: 21,
    })
    expect(nodes).toContainEqual({
      type: 'math_display',
      value: '\\frac{1}{2}',
      rawStart: 26,
      rawEnd: 41,
    })
    expect(nodes.some((n) => n.type === 'italic')).toBe(false)
    expect(nodes.some((n) => n.type === 'strike')).toBe(false)
  })

  it('parses standalone and inline local images with optional width without matching links', () => {
    expect(parseBulletBlock('![Synapse|480](media:img123)')).toEqual({
      kind: 'image',
      src: 'media:img123',
      alt: 'Synapse',
      width: 480,
    })

    const inlineNodes = parseInlineMarkdown(
      'Identify ![Cell|280](media:cell1) :: Mitochondria',
    )
    expect(inlineNodes).toContainEqual({
      type: 'image',
      src: 'media:cell1',
      alt: 'Cell',
      width: 280,
      rawStart: 9,
      rawEnd: 33,
    })
    expect(inlineNodes.some((n) => n.type === 'link')).toBe(false)
  })
})
