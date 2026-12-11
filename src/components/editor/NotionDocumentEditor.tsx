import {
  memo,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react'
import type { Editor } from '@tiptap/core'
import { EditorContent, useEditor } from '@tiptap/react'
import { FileText, Hash, X } from 'lucide-react'
import { FloatingPortal } from '@/components/FloatingPortal'
import { BlockActionsMenu } from '@/components/editor/BlockActionsMenu'
import { EditorHostProvider } from '@/components/editor/EditorHostContext'
import type {
  EditorBlockHostApi,
  EditorDataHostApi,
} from '@/components/editor/useEditorHost'
import { FloatingBubbleMenu } from '@/components/editor/FloatingBubbleMenu'
import { FullScreenActionsMenu } from '@/components/editor/FullScreenActionsMenu'
import { BottomInsertToolbar } from '@/components/editor/BottomInsertToolbar'
import { createNotionExtensions } from '@/components/editor/notionExtensions'
import {
  deleteRemBlocksByIds,
  duplicateRemBlockById,
  ensureEmptyBlockAfter,
  findDeepestRemBlockAtPos,
  findRemBlockById,
  focusOrAppendTrailingBlock,
  getAllTouchedRemBlocks,
  insertChildBulletForRem,
  insertNewBlockBelow,
  insertOutlinePasteInEditor,
  moveRemBlockById,
  setRemBlocksHighlightColor,
  turnRemBlocksInto,
} from '@/components/editor/outlinerCommands'
import { setRemsCardsSuspendedBatch } from '@/db/cardRepository'
import { saveImageFile } from '@/db/mediaRepository'
import {
  softDeleteRem,
  syncDocumentTreeFromEditor,
} from '@/db/remRepository'
import { useIsAiConfigured } from '@/lib/ai/config'
import { extractCardDelimiter, type CardOperator } from '@/lib/cardParser'
import type { RectLike } from '@/lib/floatingPosition'
import { getHighlightConfig } from '@/lib/highlights'
import { useFloatingPosition } from '@/lib/useFloatingPosition'
import { makeMediaUrl } from '@/lib/media'
import { parseOutlinePaste } from '@/lib/pasteParser'
import type { BulletDotsMode, InsertToolbarMode } from '@/lib/settingsStore'
import {
  formatQuotaExceededMessage,
  isQuotaExceededError,
  reportStorageError,
} from '@/lib/storageHealth'
import {
  createDefaultTable,
  parseDelimitedTable,
  parseMarkdownTable,
} from '@/lib/tableData'
import {
  filterSlashCommands,
  getActiveSlashQuery,
  type SlashCommandDef,
} from '@/lib/slashCommands'
import {
  buildTipTapDocFromRems,
  flattenRemsDirectForSignature,
  flattenTipTapDocToRems,
  serializeBlockNode,
} from '@/lib/tiptapCodec'
import { newId, todayIsoDate } from '@/lib/tree'
import {
  registerLocalWriteSource,
  setLocalWritePending,
} from '@/lib/unsavedChangesRegistry'
import { cn } from '@/lib/utils'
import type { Card, HighlightColor, Rem } from '@/types/domain'

interface NotionDocumentEditorProps {
  rootRemId: string
  allRems: Rem[]
  cardsByRem: Map<string, Card[]>
  bulletDots?: BulletDotsMode
  insertToolbarMode?: InsertToolbarMode
  toolbarPortalTarget?: HTMLElement | null
  onZoomRem: (id: string) => void
  onOpenReference: (title: string) => void
  onOpenCardConfig: (remId: string, anchorRect: DOMRect) => void
  onOpenPortalPicker: () => void
  onOpenOcclusionEditor?: (remId: string, imageSrc: string, imageAlt?: string) => void
  onSelectTag?: (tag: string) => void
  onOpenAiCardGenerator?: (req: {
    mode: 'selection' | 'slash'
    blockIds: string[]
    targetRemId?: string | null
  }) => void
  onOpenAiAsk?: (blockIds: string[]) => void
}

function getActiveWikiQuery(
  text: string,
): { query: string; startIndex: number; endIndex: number } | null {
  const openIdx = text.lastIndexOf('[[')
  if (openIdx === -1) return null
  const closeIdx = text.lastIndexOf(']]')
  if (closeIdx > openIdx) return null
  const query = text.slice(openIdx + 2)
  if (query.includes('\n')) return null
  return { query, startIndex: openIdx, endIndex: text.length }
}

interface ActivePopupState {
  kind: 'slash' | 'wiki'
  query: string
  from: number
  to: number
  remId: string | null
  anchorRect: RectLike
}

function EditorAnchoredPopup({
  anchorRect,
  children,
}: {
  anchorRect: RectLike
  children: React.ReactNode
}) {
  const { floatingRef, style } = useFloatingPosition({
    open: true,
    anchorRect,
    preferredPlacement: 'bottom',
    align: 'start',
    offset: 6,
    margin: 8,
    maxHeightCap: 288,
    fallbackWidth: 288,
    fallbackHeight: 260,
  })

  return (
    <FloatingPortal>
      <div
        ref={floatingRef}
        style={style}
        onMouseDown={(e) => e.preventDefault()}
        className="z-50 w-[min(18rem,calc(100vw-16px))] max-h-[min(18rem,calc(100dvh-24px))] overflow-y-auto rounded-xl border bg-popover p-1 text-popover-foreground shadow-2xl"
      >
        {children}
      </div>
    </FloatingPortal>
  )
}

export const NotionDocumentEditor = memo(function NotionDocumentEditor({
  rootRemId,
  allRems,
  cardsByRem,
  bulletDots = 'nested',
  insertToolbarMode = 'focused',
  toolbarPortalTarget,
  onZoomRem,
  onOpenReference,
  onOpenCardConfig,
  onOpenPortalPicker,
  onOpenOcclusionEditor,
  onSelectTag,
  onOpenAiCardGenerator,
  onOpenAiAsk,
}: NotionDocumentEditorProps) {
  const aiConfigured = useIsAiConfigured()
  const extensions = useMemo(() => createNotionExtensions(), [])
  const initialDoc = useMemo(
    () => buildTipTapDocFromRems(allRems, rootRemId),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rootRemId],
  )
  const isEmptyDoc = (initialDoc.content?.length ?? 0) === 0
  const starterContent = useMemo(
    () =>
      isEmptyDoc
        ? {
            type: 'doc',
            content: [
              {
                type: 'remBlock',
                attrs: { id: newId(), collapsed: false, highlightColor: null },
                content: [{ type: 'paragraph' }],
              },
            ],
          }
        : initialDoc,
    [isEmptyDoc, initialDoc],
  )

  const initialSig = useMemo(() => {
    const direct = flattenRemsDirectForSignature(allRems, rootRemId)
    return JSON.stringify(
      direct.length > 0 ? direct : flattenTipTapDocToRems(initialDoc, rootRemId),
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialDoc, rootRemId])
  const lastKnownSigRef = useRef<string>(initialSig)
  const lastSyncedOutSigRef = useRef<string>(initialSig)
  const syncTimerRef = useRef<number | null>(null)
  const rootRemIdRef = useRef(rootRemId)
  const pendingFlushRef = useRef<(() => Promise<void>) | null>(null)
  const inFlightSyncCountRef = useRef(0)
  const writeSourceId = `editor:${useId()}`

  const flushPendingSync = useCallback(async () => {
    if (syncTimerRef.current !== null) {
      window.clearTimeout(syncTimerRef.current)
      syncTimerRef.current = null
    }
    const flush = pendingFlushRef.current
    if (flush) {
      await flush()
    }
  }, [])

  const [editorError, setEditorError] = useState<string | null>(null)
  const [popup, setPopup] = useState<ActivePopupState | null>(null)
  const [popupIndex, setPopupIndex] = useState(0)
  const [dismissedSlashPos, setDismissedSlashPos] = useState<number | null>(null)
  const [bubbleState, setBubbleState] = useState<{
    position: { top: number; left: number }
    anchorRect: RectLike
    selectionRange: { from: number; to: number }
    touchedBlockIds: string[]
    hasCards: boolean
    hasBasicDelimiterCards: boolean
    allCardsSuspended: boolean
  } | null>(null)
  const [moreMenuState, setMoreMenuState] = useState<{
    selectionRange: { from: number; to: number }
    touchedBlockIds: string[]
    hasCards: boolean
    hasBasicDelimiterCards: boolean
    allCardsSuspended: boolean
  } | null>(null)
  const [blockMenuState, setBlockMenuState] = useState<{
    remId: string
    anchorRect: DOMRect
  } | null>(null)
  const [draggingRemId, setDraggingRemId] = useState<string | null>(null)

  const menuKeyHandlerRef = useRef<(e: KeyboardEvent) => boolean>(() => false)
  const editorRef = useRef<Editor | null>(null)
  const onSelectTagRef = useRef(onSelectTag)
  const imageInputRef = useRef<HTMLInputElement>(null)
  const pendingImageTargetRef = useRef<string | null>(null)
  const insertImageFilesRef = useRef<
    (files: File[], targetRemId?: string | null) => Promise<void>
  >(async () => {})

  useEffect(() => {
    onSelectTagRef.current = onSelectTag
  }, [onSelectTag])

  const extractClipboardImageFiles = (data: DataTransfer | null): File[] => {
    if (!data) return []
    const files = Array.from(data.files ?? []).filter((f) =>
      f.type.startsWith('image/'),
    )
    if (files.length > 0) return files
    const fromItems: File[] = []
    for (const item of Array.from(data.items ?? [])) {
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const file = item.getAsFile()
        if (file) fromItems.push(file)
      }
    }
    return fromItems
  }

  const editor = useEditor(
    {
      extensions,
      content: starterContent,
      immediatelyRender: true,
      editorProps: {
        attributes: {
          class: 'focus:outline-none',
        },
        handleKeyDown: (_view, event) => {
          return menuKeyHandlerRef.current(event)
        },
        handlePaste: (view, event) => {
          if (view.state.selection.$from.parent.type.name === 'codeBlock') {
            return false
          }
          const imageFiles = extractClipboardImageFiles(event.clipboardData)
          if (imageFiles.length > 0) {
            event.preventDefault()
            void insertImageFilesRef.current(imageFiles)
            return true
          }
          const text = event.clipboardData?.getData('text/plain') ?? ''
          if (!text.includes('\n')) return false
          const pastedTable =
            parseMarkdownTable(text) ?? parseDelimitedTable(text)
          if (pastedTable && editorRef.current) {
            const ed = editorRef.current
            const { $from } = ed.state.selection
            let enclosingRemId: string | null = null
            for (let d = $from.depth; d >= 1; d--) {
              const anc = $from.node(d)
              if (anc.type.name === 'remBlock' && typeof anc.attrs.id === 'string') {
                enclosingRemId = anc.attrs.id
                break
              }
            }
            const node = ed.state.schema.nodes.tableBlock.create({
              tableData: pastedTable,
            })
            if (
              $from.parent.type.name === 'paragraph' &&
              $from.parent.content.size === 0
            ) {
              ed.view.dispatch(
                ed.state.tr.replaceWith($from.before(), $from.after(), node),
              )
              if (enclosingRemId) {
                ensureEmptyBlockAfter(ed, enclosingRemId)
              }
            } else {
              ed.chain().focus().insertContent(node.toJSON()).run()
              const afterSel = ed.state.selection.$from
              for (let d = afterSel.depth; d >= 1; d--) {
                const anc = afterSel.node(d)
                if (anc.type.name === 'remBlock' && typeof anc.attrs.id === 'string') {
                  ensureEmptyBlockAfter(ed, anc.attrs.id)
                  break
                }
              }
            }
            event.preventDefault()
            return true
          }
          const parsed = parseOutlinePaste(text)
          if (parsed.length <= 1) return false
          if (
            editorRef.current &&
            insertOutlinePasteInEditor(editorRef.current, parsed)
          ) {
            event.preventDefault()
            return true
          }
          return false
        },
        handleDrop: (view, event) => {
          if (
            event.dataTransfer?.types.includes(
              'application/x-opencard-rem-block',
            )
          ) {
            event.preventDefault()
            return true
          }
          const imageFiles = extractClipboardImageFiles(event.dataTransfer)
          if (imageFiles.length > 0) {
            event.preventDefault()
            const dropPos = view.posAtCoords({
              left: event.clientX,
              top: event.clientY,
            })
            if (dropPos && editorRef.current) {
              editorRef.current.commands.setTextSelection(dropPos.pos)
            }
            void insertImageFilesRef.current(imageFiles)
            return true
          }
          return false
        },
        handleClick: (_view, _pos, event) => {
          const target = event.target as HTMLElement | null
          const tagEl = target?.closest?.('[data-tag]') as HTMLElement | null
          const tag = tagEl?.getAttribute('data-tag')
          if (tag && onSelectTagRef.current) {
            event.preventDefault()
            onSelectTagRef.current(tag)
            return true
          }
          return false
        },
      },
      onUpdate: ({ editor: ed }) => {
        const currentRoot = rootRemIdRef.current
        const flat = flattenTipTapDocToRems(ed.getJSON(), currentRoot)
        const sig = JSON.stringify(flat)
        if (sig === lastKnownSigRef.current) return
        lastKnownSigRef.current = sig

        if (syncTimerRef.current !== null) {
          window.clearTimeout(syncTimerRef.current)
        }
        const runSync = async () => {
          syncTimerRef.current = null
          pendingFlushRef.current = null
          lastSyncedOutSigRef.current = sig
          inFlightSyncCountRef.current += 1
          setLocalWritePending(writeSourceId, true)
          try {
            await syncDocumentTreeFromEditor(currentRoot, flat)
          } catch (err) {
            if (isQuotaExceededError(err)) {
              const msg = formatQuotaExceededMessage('storage')
              setEditorError(msg)
              reportStorageError(msg, 'quota')
            } else {
              console.error('Failed to save document edits:', err)
            }
          } finally {
            inFlightSyncCountRef.current = Math.max(
              0,
              inFlightSyncCountRef.current - 1,
            )
            setLocalWritePending(
              writeSourceId,
              syncTimerRef.current !== null ||
                pendingFlushRef.current !== null ||
                inFlightSyncCountRef.current > 0,
            )
          }
        }
        pendingFlushRef.current = runSync
        setLocalWritePending(writeSourceId, true)
        syncTimerRef.current = window.setTimeout(() => {
          void runSync()
        }, 160)
      },
      onBlur: () => {
        void flushPendingSync()
      },
    },
    [rootRemId],
  )

  useEffect(() => {
    editorRef.current = editor
  }, [editor])

  const insertImageFiles = useCallback(
    async (files: File[], targetRemId?: string | null) => {
      if (!editor || files.length === 0) return
      const imageFiles = files.filter((f) => f.type.startsWith('image/'))
      if (imageFiles.length === 0) return

      setEditorError(null)
      let savedAssets: Array<{
        asset: Awaited<ReturnType<typeof saveImageFile>>
        alt: string
      }>
      try {
        savedAssets = await Promise.all(
          imageFiles.map(async (file) => ({
            asset: await saveImageFile(file),
            alt: file.name ? file.name.replace(/\.[^.]+$/, '') : '',
          })),
        )
      } catch (err) {
        const msg = isQuotaExceededError(err)
          ? formatQuotaExceededMessage('image')
          : err instanceof Error
            ? err.message
            : 'Failed to insert image.'
        setEditorError(msg)
        if (isQuotaExceededError(err)) {
          reportStorageError(msg, 'quota')
        }
        return
      }

      for (let i = 0; i < savedAssets.length; i++) {
        const { asset, alt } = savedAssets[i]
        const src = makeMediaUrl(asset.id)
        const { state, view } = editor

        if (i === 0 && targetRemId) {
          const found = findRemBlockById(state.doc, targetRemId)
          const body = found?.node.firstChild
          if (found && body && body.type.name === 'paragraph' && body.content.size === 0) {
            const bodyPos = found.pos + 1
            const node = state.schema.nodes.imageBlock.create({
              src,
              alt,
              width: null,
            })
            view.dispatch(
              state.tr.replaceWith(bodyPos, bodyPos + body.nodeSize, node),
            )
            continue
          }
        }

        const { $from } = editor.state.selection
        if (
          i === 0 &&
          !targetRemId &&
          $from.parent.type.name === 'paragraph' &&
          $from.parent.content.size === 0
        ) {
          const paraPos = $from.before()
          const paraEnd = $from.after()
          const node = editor.state.schema.nodes.imageBlock.create({
            src,
            alt,
            width: null,
          })
          editor.view.dispatch(editor.state.tr.replaceWith(paraPos, paraEnd, node))
          continue
        }

        if (targetRemId && i === 0) {
          const found = findRemBlockById(editor.state.doc, targetRemId)
          const body = found?.node.firstChild
          if (found && body && body.isTextblock) {
            editor
              .chain()
              .focus()
              .setTextSelection(found.pos + 1 + body.content.size)
              .insertContent({
                type: 'imageInline',
                attrs: { src, alt, width: null },
              })
              .run()
            continue
          }
        }

        editor
          .chain()
          .focus()
          .insertContent({
            type: 'imageInline',
            attrs: { src, alt, width: null },
          })
          .run()
      }
    },
    [editor],
  )

  useEffect(() => {
    insertImageFilesRef.current = insertImageFiles
  }, [insertImageFiles])

  useEffect(() => {
    const unregister = registerLocalWriteSource(writeSourceId, () => {
      void flushPendingSync()
    })
    const handlePageHide = () => {
      void flushPendingSync()
    }
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        void flushPendingSync()
      }
    }

    window.addEventListener('pagehide', handlePageHide)
    document.addEventListener('visibilitychange', handleVisibilityChange)
    return () => {
      window.removeEventListener('pagehide', handlePageHide)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      unregister()
      if (
        syncTimerRef.current === null &&
        pendingFlushRef.current === null &&
        inFlightSyncCountRef.current === 0
      ) {
        setLocalWritePending(writeSourceId, false)
      }
    }
  }, [writeSourceId, flushPendingSync])

  useEffect(() => {
    rootRemIdRef.current = rootRemId
    return () => {
      void flushPendingSync()
    }
  }, [rootRemId, flushPendingSync])

  // Sync external Dexie changes (e.g. CardConfigPopover, embed added, remote sync)
  useEffect(() => {
    if (!editor) return
    const rawDexieFlat = flattenRemsDirectForSignature(allRems, rootRemId)
    if (rawDexieFlat.length === 0) return

    const rawDexieSig = JSON.stringify(rawDexieFlat)

    if (
      rawDexieSig === lastSyncedOutSigRef.current ||
      rawDexieSig === lastKnownSigRef.current
    ) {
      lastKnownSigRef.current = rawDexieSig
      return
    }
    if (!pendingFlushRef.current) {
      const incomingDoc = buildTipTapDocFromRems(allRems, rootRemId)
      if ((incomingDoc.content?.length ?? 0) === 0) return
      const sel = editor.state.selection
      lastKnownSigRef.current = rawDexieSig
      lastSyncedOutSigRef.current = rawDexieSig
      editor.commands.setContent(incomingDoc, { emitUpdate: false })
      try {
        const clampedFrom = Math.min(sel.from, editor.state.doc.content.size)
        const clampedTo = Math.min(sel.to, editor.state.doc.content.size)
        editor.commands.setTextSelection({ from: clampedFrom, to: clampedTo })
      } catch {
        // Ignore if previous offset is invalid after structural change
      }
    }
  }, [editor, allRems, rootRemId])

  // Track selection -> Bubble Menu, Slash Menu, WikiLink Menu
  const refreshSelectionOverlays = useCallback(() => {
    if (!editor) return
    const { state, view } = editor
    const { selection } = state
    const { $from, from, to, empty } = selection

    if (!empty) {
      setPopup(null)
      const touched = getAllTouchedRemBlocks(state.doc, from, to)
      const touchedIds = touched.map((b) => b.id)

      // Don't show bubble bar for single horizontalRule/embed/mathBlock/imageBlock selection
      if (
        touched.length === 1 &&
        (touched[0].node.firstChild?.type.name === 'horizontalRule' ||
          touched[0].node.firstChild?.type.name === 'portalBlock' ||
          touched[0].node.firstChild?.type.name === 'mathBlock' ||
          touched[0].node.firstChild?.type.name === 'imageBlock')
      ) {
        setBubbleState(null)
        return
      }

      if (touchedIds.length > 0 && editor.isFocused) {
        let totalCards = 0
        let suspended = 0
        let basicDelims = 0
        for (const b of touched) {
          const cards = cardsByRem.get(b.id) ?? []
          for (const c of cards) {
            totalCards += 1
            if (c.suspended) suspended += 1
          }
          const body = b.node.firstChild
          if (
            body &&
            body.type.name !== 'portalBlock' &&
            body.type.name !== 'codeBlock' &&
            body.type.name !== 'mathBlock' &&
            body.type.name !== 'imageBlock'
          ) {
            const delim = extractCardDelimiter(serializeBlockNode(body.toJSON()))
            if (delim && !delim.isMultiline) basicDelims += 1
          }
        }

        const startCoords = view.coordsAtPos(from)
        const endCoords = view.coordsAtPos(to)
        const anchorLeft = Math.min(startCoords.left, endCoords.left)
        const anchorRight = Math.max(startCoords.right, endCoords.right)
        const anchorTop = Math.min(startCoords.top, endCoords.top)
        const anchorBottom = Math.max(startCoords.bottom, endCoords.bottom)
        const selectionAnchorRect: RectLike = {
          top: anchorTop,
          bottom: anchorBottom,
          left: anchorLeft,
          right: anchorRight,
          width: Math.max(0, anchorRight - anchorLeft),
          height: Math.max(0, anchorBottom - anchorTop),
        }

        setBubbleState({
          position: {
            top: anchorTop - 10,
            left: (anchorLeft + anchorRight) / 2,
          },
          anchorRect: selectionAnchorRect,
          selectionRange: { from, to },
          touchedBlockIds: touchedIds,
          hasCards: totalCards > 0,
          hasBasicDelimiterCards: basicDelims > 0,
          allCardsSuspended: totalCards > 0 && suspended === totalCards,
        })
      } else {
        setBubbleState(null)
      }
      return
    }

    setBubbleState(null)

    if (!editor.isFocused || !$from.parent.isTextblock || $from.parent.type.name === 'codeBlock') {
      setPopup(null)
      return
    }

    const textBefore = $from.parent.textBetween(
      0,
      $from.parentOffset,
      undefined,
      '\ufffc',
    )
    const blockStart = $from.pos - $from.parentOffset
    let remId: string | null = null
    for (let d = $from.depth; d >= 1; d--) {
      if ($from.node(d).type.name === 'remBlock') {
        remId = ($from.node(d).attrs.id as string) ?? null
        break
      }
    }

    const wiki = getActiveWikiQuery(textBefore)
    if (wiki) {
      const coords = view.coordsAtPos($from.pos)
      setPopup({
        kind: 'wiki',
        query: wiki.query,
        from: blockStart + wiki.startIndex,
        to: $from.pos,
        remId,
        anchorRect: {
          top: coords.top,
          bottom: coords.bottom,
          left: coords.left,
          right: coords.right,
          width: Math.max(0, coords.right - coords.left),
          height: Math.max(0, coords.bottom - coords.top),
        },
      })
      setPopupIndex(0)
      return
    }

    const slash = getActiveSlashQuery(textBefore, textBefore.length)
    if (slash) {
      const pmFrom = blockStart + slash.startIndex
      if (dismissedSlashPos === pmFrom) {
        setPopup(null)
        return
      }
      const coords = view.coordsAtPos($from.pos)
      setPopup({
        kind: 'slash',
        query: slash.query,
        from: pmFrom,
        to: $from.pos,
        remId,
        anchorRect: {
          top: coords.top,
          bottom: coords.bottom,
          left: coords.left,
          right: coords.right,
          width: Math.max(0, coords.right - coords.left),
          height: Math.max(0, coords.bottom - coords.top),
        },
      })
      setPopupIndex(0)
      return
    }

    setDismissedSlashPos(null)
    setPopup(null)
  }, [editor, cardsByRem, dismissedSlashPos])

  useEffect(() => {
    if (!editor) return
    editor.on('selectionUpdate', refreshSelectionOverlays)
    editor.on('update', refreshSelectionOverlays)
    editor.on('blur', () => {
      window.setTimeout(() => {
        if (!editor.isFocused) {
          setBubbleState(null)
        }
      }, 150)
    })
    return () => {
      editor.off('selectionUpdate', refreshSelectionOverlays)
      editor.off('update', refreshSelectionOverlays)
    }
  }, [editor, refreshSelectionOverlays])

  const wikiCandidates = useMemo(() => {
    if (!popup || popup.kind !== 'wiki') return []
    const q = popup.query.trim().toLowerCase()
    return allRems
      .filter(
        (r) =>
          r.deletedAt === null &&
          r.id !== popup.remId &&
          (r.type === 'document' || r.type === 'bullet') &&
          r.content.trim().length > 0 &&
          (!q || r.content.toLowerCase().includes(q)),
      )
      .slice(0, 7)
  }, [popup, allRems])

  const slashCandidates = useMemo(() => {
    if (!popup || popup.kind !== 'slash') return []
    return filterSlashCommands(popup.query, { aiConfigured }).slice(0, 10)
  }, [popup, aiConfigured])

  const executeWikiPick = useCallback(
    (title: string) => {
      if (!editor || !popup || popup.kind !== 'wiki') return
      editor
        .chain()
        .focus()
        .deleteRange({ from: popup.from, to: popup.to })
        .insertContent({ type: 'wikiLink', attrs: { title } })
        .run()
      setPopup(null)
    },
    [editor, popup],
  )

  const executeEditorCommand = useCallback(
    (commandId: string, explicitTargetRemId?: string | null) => {
      if (!editor) return

      let targetRemId =
        explicitTargetRemId ??
        ((findDeepestRemBlockAtPos(editor.state.doc, editor.state.selection.from)
          ?.remNode.attrs.id as string | undefined) ??
          null)

      if (!targetRemId) {
        focusOrAppendTrailingBlock(editor)
        targetRemId =
          (findDeepestRemBlockAtPos(
            editor.state.doc,
            editor.state.selection.from,
          )?.remNode.attrs.id as string | undefined) ?? null
      }
      if (!targetRemId) return

      if (
        commandId === 'h1' ||
        commandId === 'h2' ||
        commandId === 'h3' ||
        commandId === 'todo' ||
        commandId === 'quote' ||
        commandId === 'code' ||
        commandId === 'math'
      ) {
        turnRemBlocksInto(editor, [targetRemId], commandId)
        if (commandId === 'code') {
          const updated = findRemBlockById(editor.state.doc, targetRemId)
          const body = updated?.node.firstChild
          if (updated && body?.type.name === 'codeBlock') {
            editor
              .chain()
              .focus()
              .setTextSelection(updated.pos + 2 + body.content.size)
              .run()
          } else {
            editor.commands.focus()
          }
        } else if (commandId !== 'math') {
          editor.commands.focus()
        }
        return
      }

      if (commandId === 'image') {
        pendingImageTargetRef.current = targetRemId
        imageInputRef.current?.click()
        return
      }

      if (commandId === 'table') {
        const found = findRemBlockById(editor.state.doc, targetRemId)
        const body = found?.node.firstChild
        const tableNode = editor.state.schema.nodes.tableBlock.create({
          tableData: createDefaultTable(),
        })
        let tableRemId = targetRemId
        if (
          found &&
          body &&
          body.type.name === 'paragraph' &&
          body.content.size === 0
        ) {
          const bodyPos = found.pos + 1
          editor.view.dispatch(
            editor.state.tr.replaceWith(
              bodyPos,
              bodyPos + body.nodeSize,
              tableNode,
            ),
          )
        } else {
          tableRemId = newId()
          const newRem = editor.state.schema.nodes.remBlock.create(
            { id: tableRemId, collapsed: false, highlightColor: null },
            [tableNode],
          )
          const insertPos = found
            ? found.pos + found.node.nodeSize
            : editor.state.doc.content.size
          editor.view.dispatch(editor.state.tr.insert(insertPos, newRem))
        }
        ensureEmptyBlockAfter(editor, tableRemId)
        return
      }

      if (commandId === 'divider') {
        turnRemBlocksInto(editor, [targetRemId], 'divider')
        insertNewBlockBelow(editor, targetRemId)
        return
      }

      if (commandId === 'embed') {
        onOpenPortalPicker()
        return
      }

      if (commandId === 'ai-cards') {
        const capturedRemId = targetRemId
        void (async () => {
          await flushPendingSync()
          onOpenAiCardGenerator?.({
            mode: 'slash',
            blockIds: [capturedRemId],
            targetRemId: capturedRemId,
          })
        })()
        return
      }

      if (commandId.startsWith('color-')) {
        const raw = commandId.replace('color-', '')
        const color = raw === 'clear' ? null : (raw as HighlightColor)
        setRemBlocksHighlightColor(editor, [targetRemId], color)
        return
      }

      if (commandId === 'collapse') {
        const found = findRemBlockById(editor.state.doc, targetRemId)
        if (found) {
          editor.view.dispatch(
            editor.state.tr.setNodeMarkup(found.pos, undefined, {
              ...found.node.attrs,
              collapsed: !found.node.attrs.collapsed,
            }),
          )
        }
        return
      }

      if (commandId === 'duplicate') {
        duplicateRemBlockById(editor, targetRemId)
        return
      }

      if (commandId === 'delete') {
        deleteRemBlocksByIds(editor, [targetRemId])
        return
      }

      // Inline insertions require a writable textblock (and not codeBlock for cards/math/link)
      const currentBlock = findRemBlockById(editor.state.doc, targetRemId)
      const currentBody = currentBlock?.node.firstChild
      const needsNewInlineBlock =
        !currentBody ||
        !currentBody.isTextblock ||
        (currentBody.type.name === 'codeBlock' && commandId !== 'today')

      if (needsNewInlineBlock) {
        const createdId = insertNewBlockBelow(editor, targetRemId)
        if (createdId) {
          targetRemId = createdId
        }
      }

      const cardOpMap: Record<string, CardOperator> = {
        'card-forward': '::',
        'card-reverse': '<<',
        'card-bidi': '<>',
        'card-multi': ':::',
        'card-list': '::*',
        'card-ordered-list': '::1',
      }
      const cardOp = cardOpMap[commandId]
      if (cardOp) {
        const found = findRemBlockById(editor.state.doc, targetRemId)
        const body = found?.node.firstChild
        let existingDelimPos: number | null = null
        let existingDelimAttrs: Record<string, unknown> | null = null
        if (found && body) {
          body.descendants((child, relPos) => {
            if (child.type.name === 'cardDelimiter') {
              existingDelimPos = found.pos + 2 + relPos
              existingDelimAttrs = child.attrs
              return false
            }
          })
        }

        if (existingDelimPos !== null) {
          editor.view.dispatch(
            editor.state.tr
              .setNodeMarkup(existingDelimPos, undefined, {
                ...(existingDelimAttrs ?? {}),
                operator: cardOp,
              })
              .scrollIntoView(),
          )
          editor.commands.focus()
        } else {
          editor
            .chain()
            .focus()
            .insertContent({ type: 'cardDelimiter', attrs: { operator: cardOp } })
            .run()
        }

        if (
          commandId === 'card-multi' ||
          commandId === 'card-list' ||
          commandId === 'card-ordered-list'
        ) {
          insertChildBulletForRem(editor, targetRemId)
        }
        return
      }

      if (commandId === 'cloze') {
        editor.chain().focus().toggleCloze(1).run()
        return
      }

      if (commandId === 'math-inline') {
        editor
          .chain()
          .focus()
          .insertContent({
            type: 'mathInline',
            attrs: { latex: '', display: false },
          })
          .run()
        return
      }

      if (commandId === 'link') {
        editor.chain().focus().insertContent('[[').run()
        return
      }

      if (commandId === 'hl-inline') {
        editor.chain().focus().toggleHighlight({ color: 'yellow' }).run()
        return
      }

      if (commandId === 'today') {
        editor.chain().focus().insertContent(todayIsoDate()).run()
      }
    },
    [editor, onOpenPortalPicker, flushPendingSync, onOpenAiCardGenerator],
  )

  const executeSlashPick = useCallback(
    (cmd: SlashCommandDef) => {
      if (!editor || !popup || popup.kind !== 'slash') return
      const targetRemId = popup.remId

      editor.chain().focus().deleteRange({ from: popup.from, to: popup.to }).run()
      setPopup(null)

      if (!targetRemId) return
      executeEditorCommand(cmd.id, targetRemId)
    },
    [editor, popup, executeEditorCommand],
  )

  // Keyboard navigation for Slash / WikiLink menus
  useEffect(() => {
    menuKeyHandlerRef.current = (e: KeyboardEvent) => {
      if (!popup) return false
      const items =
        popup.kind === 'wiki' ? wikiCandidates : slashCandidates
      if (items.length === 0) {
        if (e.key === 'Escape') {
          e.preventDefault()
          if (popup.kind === 'slash') setDismissedSlashPos(popup.from)
          setPopup(null)
          return true
        }
        return false
      }

      if (e.key === 'ArrowDown') {
        e.preventDefault()
        setPopupIndex((i) => (i + 1) % items.length)
        return true
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault()
        setPopupIndex((i) => (i - 1 + items.length) % items.length)
        return true
      }
      if (e.key === 'Enter' || (e.key === 'Tab' && !e.shiftKey)) {
        e.preventDefault()
        if (popup.kind === 'wiki') {
          const chosen = wikiCandidates[popupIndex] ?? wikiCandidates[0]
          if (chosen) executeWikiPick(chosen.content.trim())
        } else {
          const chosen = slashCandidates[popupIndex] ?? slashCandidates[0]
          if (chosen) executeSlashPick(chosen)
        }
        return true
      }
      if (e.key === 'Escape') {
        e.preventDefault()
        if (popup.kind === 'slash') setDismissedSlashPos(popup.from)
        setPopup(null)
        return true
      }
      return false
    }
  }, [
    popup,
    wikiCandidates,
    slashCandidates,
    popupIndex,
    executeWikiPick,
    executeSlashPick,
  ])

  const onOpenCardConfigRef = useRef(onOpenCardConfig)
  const onOpenReferenceRef = useRef(onOpenReference)
  const onZoomRemRef = useRef(onZoomRem)
  const onOpenOcclusionEditorRef = useRef(onOpenOcclusionEditor)

  useEffect(() => {
    onOpenCardConfigRef.current = onOpenCardConfig
    onOpenReferenceRef.current = onOpenReference
    onZoomRemRef.current = onZoomRem
    onOpenOcclusionEditorRef.current = onOpenOcclusionEditor
  }, [onOpenCardConfig, onOpenReference, onZoomRem, onOpenOcclusionEditor])

  const openBlockMenuRemId = blockMenuState?.remId ?? null

  const blockHostApi = useMemo<EditorBlockHostApi>(
    () => ({
      draggingRemId,
      bulletDots,
      openBlockMenuRemId,
      onDragBlockStart: (remId) => setDraggingRemId(remId),
      onDragBlockEnd: () => setDraggingRemId(null),
      onMoveBlock: (sourceId, targetId, placement) => {
        if (!editor) return
        moveRemBlockById(editor, sourceId, targetId, placement)
      },
      onOpenCardConfig: (remId, anchorRect) =>
        onOpenCardConfigRef.current(remId, anchorRect),
      onOpenReference: (title) => onOpenReferenceRef.current(title),
      onZoomRem: (remId) => onZoomRemRef.current(remId),
      onOpenBlockMenu: (remId, anchorRect) =>
        setBlockMenuState((cur) =>
          cur?.remId === remId ? null : { remId, anchorRect },
        ),
      onInsertBlockBelow: (remId, openSlash) => {
        if (!editor) return
        insertNewBlockBelow(editor, remId, openSlash ? '/' : '')
      },
      onRemovePortal: (remId) => {
        if (editor) {
          deleteRemBlocksByIds(editor, [remId])
        } else {
          void softDeleteRem(remId)
        }
      },
      onOpenOcclusionEditor: (remId, imageSrc, imageAlt) =>
        onOpenOcclusionEditorRef.current?.(remId, imageSrc, imageAlt),
    }),
    [draggingRemId, bulletDots, openBlockMenuRemId, editor],
  )

  const nonEmptyChildBulletCountByParent = useMemo(() => {
    const map = new Map<string, number>()
    for (const r of allRems) {
      if (
        r.deletedAt === null &&
        r.type === 'bullet' &&
        r.parentId &&
        r.content.trim().length > 0
      ) {
        map.set(r.parentId, (map.get(r.parentId) ?? 0) + 1)
      }
    }
    return map
  }, [allRems])

  const dataHostApi = useMemo<EditorDataHostApi>(
    () => ({
      allRems,
      cardsByRem,
      nonEmptyChildBulletCountByParent,
    }),
    [allRems, cardsByRem, nonEmptyChildBulletCountByParent],
  )

  const blockMenuHasBasicDelim = useMemo(() => {
    if (!blockMenuState || !editor) return false
    const found = findRemBlockById(editor.state.doc, blockMenuState.remId)
    const body = found?.node.firstChild
    if (
      !body ||
      body.type.name === 'portalBlock' ||
      body.type.name === 'codeBlock' ||
      body.type.name === 'mathBlock' ||
      body.type.name === 'imageBlock'
    ) {
      return false
    }
    const delim = extractCardDelimiter(serializeBlockNode(body.toJSON()))
    return Boolean(delim && !delim.isMultiline)
  }, [blockMenuState, editor])

  const bubbleCardState = useMemo(() => {
    if (!bubbleState) {
      return { hasCards: false, allCardsSuspended: false }
    }
    let total = 0
    let suspended = 0
    for (const id of bubbleState.touchedBlockIds) {
      const cards = cardsByRem.get(id) ?? []
      for (const c of cards) {
        total += 1
        if (c.suspended) suspended += 1
      }
    }
    return {
      hasCards: total > 0,
      allCardsSuspended: total > 0 && suspended === total,
    }
  }, [bubbleState, cardsByRem])

  const openBlockActionsFromToolbar = useCallback(() => {
    if (!editor) return
    const { state } = editor
    const { from, to } = state.selection
    let blocks = getAllTouchedRemBlocks(state.doc, from, to)
    if (blocks.length === 0) {
      const current = findDeepestRemBlockAtPos(state.doc, from)
      if (current) {
        const blockId = String(current.remNode.attrs.id ?? '')
        if (blockId) {
          blocks = [
            {
              id: blockId,
              node: current.remNode,
              pos: current.remPos,
              depth: current.remDepth,
              parentPos: -1,
            },
          ]
        }
      }
    }
    const touchedIds = blocks.map((b) => b.id).filter(Boolean)
    if (touchedIds.length === 0) return

    let totalCards = 0
    let suspended = 0
    let basicDelims = 0
    for (const b of blocks) {
      const cards = cardsByRem.get(b.id) ?? []
      for (const c of cards) {
        totalCards += 1
        if (c.suspended) suspended += 1
      }
      const body = b.node.firstChild
      if (
        body &&
        body.type.name !== 'portalBlock' &&
        body.type.name !== 'codeBlock' &&
        body.type.name !== 'mathBlock' &&
        body.type.name !== 'imageBlock'
      ) {
        const delim = extractCardDelimiter(serializeBlockNode(body.toJSON()))
        if (delim && !delim.isMultiline) basicDelims += 1
      }
    }

    setMoreMenuState({
      selectionRange: { from, to },
      touchedBlockIds: touchedIds,
      hasCards: totalCards > 0,
      hasBasicDelimiterCards: basicDelims > 0,
      allCardsSuspended: totalCards > 0 && suspended === totalCards,
    })
  }, [editor, cardsByRem])

  return (
    <div
      className="notion-tiptap relative"
      data-bullet-dots={bulletDots}
    >
      {editorError && (
        <div
          role="alert"
          data-testid="editor-storage-error"
          className="mb-3 flex items-start justify-between gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
        >
          <span className="leading-relaxed">{editorError}</span>
          <button
            type="button"
            aria-label="Dismiss error"
            onClick={() => setEditorError(null)}
            className="rounded p-0.5 hover:bg-destructive/15 shrink-0 cursor-pointer"
          >
            <X className="size-3.5" />
          </button>
        </div>
      )}
      <EditorHostProvider blockValue={blockHostApi} dataValue={dataHostApi}>
        <EditorContent editor={editor} />
      </EditorHostProvider>

      <div
        data-editor-trailing-area=""
        onMouseDown={(e) => {
          if (e.target !== e.currentTarget || !editor) return
          e.preventDefault()
          focusOrAppendTrailingBlock(editor)
        }}
        className="min-h-44 cursor-text"
      />

      <input
        ref={imageInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? [])
          const targetId = pendingImageTargetRef.current
          pendingImageTargetRef.current = null
          e.target.value = ''
          if (files.length > 0) {
            void insertImageFiles(files, targetId)
          }
        }}
      />

      {editor && (
        <BottomInsertToolbar
          editor={editor}
          mode={insertToolbarMode}
          onExecuteCommand={(id) => executeEditorCommand(id)}
          onOpenBlockActions={openBlockActionsFromToolbar}
          aiConfigured={aiConfigured}
          hasAiCardGenerator={Boolean(onOpenAiCardGenerator)}
          portalTarget={toolbarPortalTarget}
        />
      )}

      {/* Floating Notion Bubble Toolbar */}
      {editor && bubbleState && !popup && !moreMenuState && (
        <FloatingBubbleMenu
          editor={editor}
          position={bubbleState.position}
          anchorRect={bubbleState.anchorRect}
          selectionRange={bubbleState.selectionRange}
          touchedBlockIds={bubbleState.touchedBlockIds}
          hasBasicDelimiterCards={bubbleState.hasBasicDelimiterCards}
          hasCards={bubbleCardState.hasCards}
          allCardsSuspended={bubbleCardState.allCardsSuspended}
          onToggleCardsSuspended={(ids, nextSuspended) => {
            void setRemsCardsSuspendedBatch(ids, nextSuspended)
          }}
          onOpenMoreMenu={() => {
            setMoreMenuState({
              selectionRange: bubbleState.selectionRange,
              touchedBlockIds: bubbleState.touchedBlockIds,
              hasCards: bubbleCardState.hasCards,
              hasBasicDelimiterCards: bubbleState.hasBasicDelimiterCards,
              allCardsSuspended: bubbleCardState.allCardsSuspended,
            })
            setBubbleState(null)
          }}
          aiConfigured={aiConfigured}
          onGenerateCards={
            onOpenAiCardGenerator
              ? (ids) => {
                  setBubbleState(null)
                  void (async () => {
                    await flushPendingSync()
                    onOpenAiCardGenerator({
                      mode: 'selection',
                      blockIds: ids,
                    })
                  })()
                }
              : undefined
          }
          onAskAi={
            onOpenAiAsk
              ? (ids) => {
                  setBubbleState(null)
                  void (async () => {
                    await flushPendingSync()
                    onOpenAiAsk(ids)
                  })()
                }
              : undefined
          }
        />
      )}

      {/* Full-Screen More Actions Menu (⋯) */}
      {editor && moreMenuState && (
        <FullScreenActionsMenu
          editor={editor}
          selectionRange={moreMenuState.selectionRange}
          touchedBlockIds={moreMenuState.touchedBlockIds}
          hasCards={moreMenuState.hasCards}
          hasBasicDelimiterCards={moreMenuState.hasBasicDelimiterCards}
          allCardsSuspended={moreMenuState.allCardsSuspended}
          onToggleCardsSuspended={(ids, nextSuspended) => {
            void setRemsCardsSuspendedBatch(ids, nextSuspended)
          }}
          onClose={() => setMoreMenuState(null)}
          aiConfigured={aiConfigured}
          onGenerateCards={
            onOpenAiCardGenerator
              ? (ids) => {
                  void (async () => {
                    await flushPendingSync()
                    onOpenAiCardGenerator({
                      mode: 'selection',
                      blockIds: ids,
                    })
                  })()
                }
              : undefined
          }
          onAskAi={
            onOpenAiAsk
              ? (ids) => {
                  void (async () => {
                    await flushPendingSync()
                    onOpenAiAsk(ids)
                  })()
                }
              : undefined
          }
        />
      )}

      {/* Block Handle (⋮⋮) Actions Menu */}
      {editor && blockMenuState && (
        <BlockActionsMenu
          editor={editor}
          remId={blockMenuState.remId}
          anchorRect={blockMenuState.anchorRect}
          hasBasicDelimiter={blockMenuHasBasicDelim}
          onZoomRem={onZoomRem}
          onClose={() => setBlockMenuState(null)}
        />
      )}

      {/* WikiLink Autocomplete Popover */}
      {popup?.kind === 'wiki' && wikiCandidates.length > 0 && (
        <EditorAnchoredPopup anchorRect={popup.anchorRect}>
          <div className="px-2 py-1 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
            Link to Note
          </div>
          {wikiCandidates.map((cand, idx) => (
            <button
              key={cand.id}
              type="button"
              onClick={() => executeWikiPick(cand.content.trim())}
              className={cn(
                'flex w-full items-center gap-2 rounded-md px-2 py-2 sm:py-1.5 text-left text-xs transition-colors cursor-pointer',
                idx === popupIndex
                  ? 'bg-accent text-accent-foreground'
                  : 'hover:bg-accent/60',
              )}
            >
              {cand.type === 'document' ? (
                <FileText className="size-3.5 text-muted-foreground shrink-0" />
              ) : (
                <Hash className="size-3.5 text-muted-foreground shrink-0" />
              )}
              <span className="truncate">{cand.content}</span>
            </button>
          ))}
        </EditorAnchoredPopup>
      )}

      {/* Slash Command Popover */}
      {popup?.kind === 'slash' && slashCandidates.length > 0 && (
        <EditorAnchoredPopup anchorRect={popup.anchorRect}>
          <div className="px-2 py-1 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
            Slash Commands
          </div>
          {slashCandidates.map((cmd, idx) => {
            const swatchCfg =
              cmd.swatchColor && cmd.swatchColor !== 'clear'
                ? getHighlightConfig(cmd.swatchColor)
                : null
            return (
              <button
                key={cmd.id}
                type="button"
                onClick={() => executeSlashPick(cmd)}
                className={cn(
                  'flex w-full items-center justify-between gap-2 rounded-md px-2 py-2 sm:py-1.5 text-left text-xs transition-colors cursor-pointer',
                  idx === popupIndex
                    ? 'bg-accent text-accent-foreground'
                    : 'hover:bg-accent/60',
                )}
              >
                <div className="min-w-0 flex items-center gap-2">
                  {cmd.swatchColor === 'clear' ? (
                    <span className="size-3 rounded-full border border-muted-foreground/60 shrink-0" />
                  ) : swatchCfg ? (
                    <span
                      className={`size-3 rounded-full shrink-0 ${swatchCfg.swatchClass}`}
                    />
                  ) : null}
                  <div className="min-w-0">
                    <div className="font-medium truncate">{cmd.label}</div>
                    <div className="text-[10px] text-muted-foreground truncate">
                      {cmd.description}
                    </div>
                  </div>
                </div>
                <span className="text-[10px] text-muted-foreground shrink-0">
                  {cmd.category}
                </span>
              </button>
            )
          })}
        </EditorAnchoredPopup>
      )}
    </div>
  )
})
