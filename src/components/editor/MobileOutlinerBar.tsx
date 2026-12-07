import type { Editor } from '@tiptap/core'
import {
  ArrowDown,
  ArrowUp,
  Braces,
  ChevronsUpDown,
  Indent,
  Outdent,
} from 'lucide-react'
import {
  findDeepestRemBlockAtPos,
  indentSelectedBlocks,
  moveSelectedBlocks,
  outdentSelectedBlocks,
} from '@/components/editor/outlinerCommands'

interface MobileOutlinerBarProps {
  editor: Editor
}

export function MobileOutlinerBar({ editor }: MobileOutlinerBarProps) {
  function handleToggleCollapse() {
    const info = findDeepestRemBlockAtPos(
      editor.state.doc,
      editor.state.selection.from,
    )
    if (!info) return
    editor.view.dispatch(
      editor.state.tr.setNodeMarkup(info.remPos, undefined, {
        ...info.remNode.attrs,
        collapsed: !info.remNode.attrs.collapsed,
      }),
    )
  }

  return (
    <div
      aria-label="Mobile outliner toolbar"
      className="md:hidden fixed bottom-0 inset-x-0 z-30 border-t bg-background/95 backdrop-blur px-2 py-1.5 pb-[calc(0.375rem+env(safe-area-inset-bottom))] flex items-center justify-around gap-1 shadow-lg"
    >
      <button
        type="button"
        aria-label="Outdent block"
        title="Outdent (Shift+Tab)"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => outdentSelectedBlocks(editor)}
        className="flex h-9 w-10 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground active:bg-accent"
      >
        <Outdent className="size-4" />
      </button>

      <button
        type="button"
        aria-label="Indent block"
        title="Indent (Tab)"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => indentSelectedBlocks(editor)}
        className="flex h-9 w-10 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground active:bg-accent"
      >
        <Indent className="size-4" />
      </button>

      <button
        type="button"
        aria-label="Move block up"
        title="Move up (Alt+Up)"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => moveSelectedBlocks(editor, -1)}
        className="flex h-9 w-10 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground active:bg-accent"
      >
        <ArrowUp className="size-4" />
      </button>

      <button
        type="button"
        aria-label="Move block down"
        title="Move down (Alt+Down)"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => moveSelectedBlocks(editor, 1)}
        className="flex h-9 w-10 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground active:bg-accent"
      >
        <ArrowDown className="size-4" />
      </button>

      <button
        type="button"
        aria-label="Insert flashcard delimiter"
        title="Insert :: flashcard delimiter"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          editor
            .chain()
            .focus()
            .insertContent({ type: 'cardDelimiter', attrs: { operator: '::' } })
            .run()
        }}
        className="flex h-9 w-10 items-center justify-center rounded-md font-mono text-xs font-semibold text-muted-foreground hover:bg-accent hover:text-foreground active:bg-accent"
      >
        ::
      </button>

      <button
        type="button"
        aria-label="Toggle cloze"
        title="Wrap Cloze"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          editor.chain().focus().toggleCloze(1).run()
        }}
        className="flex h-9 w-10 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground active:bg-accent"
      >
        <Braces className="size-4" />
      </button>

      <button
        type="button"
        aria-label="Toggle collapse"
        title="Toggle collapse"
        onMouseDown={(e) => e.preventDefault()}
        onClick={handleToggleCollapse}
        className="flex h-9 w-10 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground active:bg-accent"
      >
        <ChevronsUpDown className="size-4" />
      </button>
    </div>
  )
}
