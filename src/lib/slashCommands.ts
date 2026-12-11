import { todayIsoDate } from '@/lib/tree'
import type { HighlightColor } from '@/types/domain'

export type SlashCategory = 'Blocks' | 'Cards & Links' | 'Colors' | 'Actions'

export interface SlashCommandDef {
  id: string
  label: string
  description: string
  category: SlashCategory
  keywords: string[]
  swatchColor?: HighlightColor | 'clear'
  requiresAi?: boolean
}

export const SLASH_COMMANDS: ReadonlyArray<SlashCommandDef> = [
  {
    id: 'h1',
    label: 'Heading 1',
    description: 'Large section heading (# )',
    category: 'Blocks',
    keywords: ['h1', 'heading', 'title', 'large'],
  },
  {
    id: 'h2',
    label: 'Heading 2',
    description: 'Medium subheading (## )',
    category: 'Blocks',
    keywords: ['h2', 'heading', 'subheading'],
  },
  {
    id: 'h3',
    label: 'Heading 3',
    description: 'Small subheading (### )',
    category: 'Blocks',
    keywords: ['h3', 'heading', 'small'],
  },
  {
    id: 'todo',
    label: 'To-do Checkbox',
    description: 'Trackable task (- [ ] )',
    category: 'Blocks',
    keywords: ['todo', 'task', 'checkbox', 'check'],
  },
  {
    id: 'quote',
    label: 'Blockquote',
    description: 'Quoted callout line (> )',
    category: 'Blocks',
    keywords: ['quote', 'blockquote', 'callout'],
  },
  {
    id: 'code',
    label: 'Code Block',
    description: 'Fenced monospace snippet (```)',
    category: 'Blocks',
    keywords: ['code', 'snippet', 'pre', 'mono'],
  },
  {
    id: 'math',
    label: 'Math Block (LaTeX)',
    description: 'Display equation ($$...$$)',
    category: 'Blocks',
    keywords: ['math', 'latex', 'katex', 'equation', 'formula', 'tex'],
  },
  {
    id: 'math-inline',
    label: 'Inline Math',
    description: 'Inline LaTeX formula ($...$)',
    category: 'Blocks',
    keywords: ['inline', 'math', 'latex', 'equation', 'formula'],
  },
  {
    id: 'image',
    label: 'Image',
    description: 'Insert local offline image',
    category: 'Blocks',
    keywords: ['image', 'img', 'photo', 'picture', 'diagram', 'upload'],
  },
  {
    id: 'table',
    label: 'Table (FSRS)',
    description: 'Insert customizable spaced-repetition table',
    category: 'Blocks',
    keywords: ['table', 'grid', 'matrix', 'spreadsheet', 'columns', 'fsrs'],
  },
  {
    id: 'divider',
    label: 'Divider',
    description: 'Horizontal rule (---)',
    category: 'Blocks',
    keywords: ['divider', 'hr', 'line', 'separator'],
  },
  {
    id: 'card-forward',
    label: 'Flashcard (Forward)',
    description: 'Insert :: delimiter',
    category: 'Cards & Links',
    keywords: ['card', 'flashcard', 'forward', '::'],
  },
  {
    id: 'card-reverse',
    label: 'Flashcard (Reverse)',
    description: 'Insert << reverse delimiter',
    category: 'Cards & Links',
    keywords: ['card', 'flashcard', 'reverse', 'back', '<<'],
  },
  {
    id: 'card-bidi',
    label: 'Flashcard (Both Ways)',
    description: 'Insert <> bidirectional delimiter',
    category: 'Cards & Links',
    keywords: ['bi', 'both', 'bidirectional', 'card', '<>'],
  },
  {
    id: 'card-multi',
    label: 'Multiline Card',
    description: 'Insert ::: (or >>>) for nested child answers',
    category: 'Cards & Links',
    keywords: ['multi', 'multiline', 'nested', 'card', ':::', '>>>'],
  },
  {
    id: 'card-list',
    label: 'Unordered List Card',
    description: 'Insert ::* for set/list recall from child bullets',
    category: 'Cards & Links',
    keywords: ['list', 'unordered', 'bullet', 'set', 'card', '::*'],
  },
  {
    id: 'card-ordered-list',
    label: 'Ordered List Card',
    description: 'Insert ::1 for ordered step-by-step recall',
    category: 'Cards & Links',
    keywords: ['ordered', 'numbered', 'sequence', 'steps', 'list', 'card', '::1'],
  },
  {
    id: 'cloze',
    label: 'Cloze Deletion',
    description: 'Insert {{c1::...}} fill-in-the-blank',
    category: 'Cards & Links',
    keywords: ['cloze', 'blank', 'fill', 'card'],
  },
  {
    id: 'ai-cards',
    label: 'Generate Flashcards (AI)',
    description: 'Generate validated flashcards from your notes',
    category: 'Cards & Links',
    keywords: ['ai', 'ai-cards', 'generate', 'flashcards', 'cards', 'tutor'],
    requiresAi: true,
  },
  {
    id: 'link',
    label: 'Link to Note',
    description: 'Insert [[WikiLink]] reference',
    category: 'Cards & Links',
    keywords: ['link', 'wikilink', 'ref', 'reference'],
  },
  {
    id: 'embed',
    label: 'Embed Note',
    description: 'Embed a live view of another note or bullet',
    category: 'Cards & Links',
    keywords: ['embed', 'transclude', 'mirror', 'live', 'reference'],
  },
  {
    id: 'hl-inline',
    label: 'Inline Highlight',
    description: 'Insert ==yellow highlight==',
    category: 'Colors',
    keywords: ['highlight', 'mark', 'inline'],
    swatchColor: 'yellow',
  },
  {
    id: 'color-yellow',
    label: 'Yellow Bullet',
    description: 'Highlight entire bullet yellow',
    category: 'Colors',
    keywords: ['yellow', 'amber', 'color', 'highlight'],
    swatchColor: 'yellow',
  },
  {
    id: 'color-red',
    label: 'Red Bullet',
    description: 'Highlight entire bullet red',
    category: 'Colors',
    keywords: ['red', 'rose', 'important', 'color'],
    swatchColor: 'red',
  },
  {
    id: 'color-green',
    label: 'Green Bullet',
    description: 'Highlight entire bullet green',
    category: 'Colors',
    keywords: ['green', 'emerald', 'color'],
    swatchColor: 'green',
  },
  {
    id: 'color-blue',
    label: 'Blue Bullet',
    description: 'Highlight entire bullet blue',
    category: 'Colors',
    keywords: ['blue', 'sky', 'info', 'color'],
    swatchColor: 'blue',
  },
  {
    id: 'color-purple',
    label: 'Purple Bullet',
    description: 'Highlight entire bullet purple',
    category: 'Colors',
    keywords: ['purple', 'violet', 'color'],
    swatchColor: 'purple',
  },
  {
    id: 'color-orange',
    label: 'Orange Bullet',
    description: 'Highlight entire bullet orange',
    category: 'Colors',
    keywords: ['orange', 'warm', 'color'],
    swatchColor: 'orange',
  },
  {
    id: 'color-clear',
    label: 'Clear Bullet Color',
    description: 'Remove bullet background highlight',
    category: 'Colors',
    keywords: ['clear', 'nocolor', 'reset', 'plain'],
    swatchColor: 'clear',
  },
  {
    id: 'today',
    label: "Today's Date",
    description: `Insert ${todayIsoDate()}`,
    category: 'Actions',
    keywords: ['today', 'date', 'now'],
  },
  {
    id: 'collapse',
    label: 'Toggle Collapse',
    description: 'Collapse or expand child bullets',
    category: 'Actions',
    keywords: ['collapse', 'expand', 'fold', 'toggle'],
  },
  {
    id: 'duplicate',
    label: 'Duplicate Bullet',
    description: 'Clone this bullet below',
    category: 'Actions',
    keywords: ['duplicate', 'clone', 'copy'],
  },
  {
    id: 'delete',
    label: 'Delete Bullet',
    description: 'Remove this bullet',
    category: 'Actions',
    keywords: ['delete', 'remove', 'trash'],
  },
]

export interface ActiveSlashQuery {
  query: string
  startIndex: number
  endIndex: number
}

export function getActiveSlashQuery(
  text: string,
  cursorPos: number,
): ActiveSlashQuery | null {
  const before = text.slice(0, cursorPos)
  const match = before.match(/(?:^|\s)(\/[^\s/]*)$/)
  if (!match) return null
  const slashToken = match[1]
  const startIndex = before.length - slashToken.length
  return {
    query: slashToken.slice(1),
    startIndex,
    endIndex: cursorPos,
  }
}

export function filterSlashCommands(
  query: string,
  options?: { aiConfigured?: boolean },
): SlashCommandDef[] {
  const q = query.trim().toLowerCase()
  const aiConfigured = options?.aiConfigured === true
  const available = SLASH_COMMANDS.filter(
    (cmd) => !cmd.requiresAi || aiConfigured,
  )
  if (!q) return [...available]

  return available.filter(
    (cmd) =>
      cmd.label.toLowerCase().includes(q) ||
      cmd.id.toLowerCase().includes(q) ||
      cmd.keywords.some((kw) => kw.includes(q)),
  )
}
