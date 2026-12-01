import { useEffect, useLayoutEffect, useRef, useState } from 'react'

interface BulletTextInputProps {
  remId: string
  content: string
  autoFocusCursorEnd?: boolean
  onRegisterRef: (remId: string, el: HTMLTextAreaElement | null) => void
  onFocusBullet: (remId: string) => void
  onBlurBullet: (remId: string) => void
  onCommitContent: (remId: string, nextContent: string) => Promise<void> | void
  onKeyDownBullet: (
    e: React.KeyboardEvent<HTMLTextAreaElement>,
    currentContent: string,
    flushNow: () => Promise<void>,
  ) => void
  onPasteOutline: (
    e: React.ClipboardEvent<HTMLTextAreaElement>,
    currentContent: string,
    flushNow: () => Promise<void>,
  ) => void
}

export function BulletTextInput({
  remId,
  content,
  autoFocusCursorEnd = false,
  onRegisterRef,
  onFocusBullet,
  onBlurBullet,
  onCommitContent,
  onKeyDownBullet,
  onPasteOutline,
}: BulletTextInputProps) {
  const [draft, setDraft] = useState(content)
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const latestDraftRef = useRef(content)
  const lastCommittedRef = useRef(content)
  const isFocusedRef = useRef(false)
  const timerRef = useRef<number | null>(null)

  // Sync external updates (e.g. CardConfig direction rewrite or paste) when not actively typing
  useEffect(() => {
    if (!isFocusedRef.current && content !== lastCommittedRef.current) {
      latestDraftRef.current = content
      lastCommittedRef.current = content
      setDraft(content)
    }
  }, [content])

  useLayoutEffect(() => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [draft])

  useEffect(() => {
    const el = textareaRef.current
    if (!el) return
    el.focus()
    if (autoFocusCursorEnd) {
      const len = el.value.length
      el.setSelectionRange(len, len)
    }
  }, [remId, autoFocusCursorEnd])

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current)
      }
      if (latestDraftRef.current !== lastCommittedRef.current) {
        lastCommittedRef.current = latestDraftRef.current
        void onCommitContent(remId, latestDraftRef.current)
      }
    }
  }, [remId, onCommitContent])

  async function flushNow() {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current)
      timerRef.current = null
    }
    if (latestDraftRef.current !== lastCommittedRef.current) {
      const toSave = latestDraftRef.current
      lastCommittedRef.current = toSave
      await onCommitContent(remId, toSave)
    }
  }

  return (
    <textarea
      ref={(el) => {
        textareaRef.current = el
        onRegisterRef(remId, el)
      }}
      rows={1}
      value={draft}
      placeholder="Type a bullet..."
      onFocus={() => {
        isFocusedRef.current = true
        onFocusBullet(remId)
      }}
      onBlur={() => {
        isFocusedRef.current = false
        void flushNow()
        onBlurBullet(remId)
      }}
      onChange={(e) => {
        const next = e.target.value
        latestDraftRef.current = next
        setDraft(next)

        if (timerRef.current !== null) {
          window.clearTimeout(timerRef.current)
        }
        timerRef.current = window.setTimeout(() => {
          timerRef.current = null
          if (latestDraftRef.current !== lastCommittedRef.current) {
            const toSave = latestDraftRef.current
            lastCommittedRef.current = toSave
            void onCommitContent(remId, toSave)
          }
        }, 140)
      }}
      onKeyDown={(e) => onKeyDownBullet(e, latestDraftRef.current, flushNow)}
      onPaste={(e) => onPasteOutline(e, latestDraftRef.current, flushNow)}
      className="flex-1 resize-none overflow-hidden bg-transparent py-1 text-[15px] leading-relaxed outline-none placeholder:text-muted-foreground/40"
    />
  )
}
