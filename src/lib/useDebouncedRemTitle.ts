import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { updateRemContent } from '@/db/remRepository'
import {
  formatQuotaExceededMessage,
  isQuotaExceededError,
  reportStorageError,
} from '@/lib/storageHealth'
import {
  registerLocalWriteSource,
  setLocalWritePending,
} from '@/lib/unsavedChangesRegistry'

export function useDebouncedRemTitle({
  remId,
  content,
}: {
  remId: string
  content: string
}) {
  const sourceId = `rem-title:${useId()}`
  const [draft, setDraft] = useState(content)
  const latestRef = useRef(content)
  const lastCommittedRef = useRef(content)
  const focusedRef = useRef(false)
  const timerRef = useRef<number | null>(null)
  const inFlightCountRef = useRef(0)

  useEffect(() => {
    if (!focusedRef.current && content !== lastCommittedRef.current) {
      latestRef.current = content
      lastCommittedRef.current = content
      setDraft(content)
    }
  }, [content])

  const commitForRem = useCallback(
    async (targetRemId: string) => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current)
        timerRef.current = null
      }
      if (latestRef.current === lastCommittedRef.current) {
        setLocalWritePending(sourceId, inFlightCountRef.current > 0)
        return
      }
      const nextValue = latestRef.current
      lastCommittedRef.current = nextValue
      inFlightCountRef.current += 1
      setLocalWritePending(sourceId, true)
      try {
        await updateRemContent(targetRemId, nextValue)
      } catch (err) {
        if (isQuotaExceededError(err)) {
          reportStorageError(formatQuotaExceededMessage('storage'), 'quota')
        } else {
          console.error('Failed to save rem title:', err)
        }
      } finally {
        inFlightCountRef.current = Math.max(0, inFlightCountRef.current - 1)
        setLocalWritePending(
          sourceId,
          timerRef.current !== null || inFlightCountRef.current > 0,
        )
      }
    },
    [sourceId],
  )

  const flushNow = useCallback(() => {
    void commitForRem(remId)
  }, [commitForRem, remId])

  useEffect(() => {
    const flushForCurrentRem = () => {
      void commitForRem(remId)
    }
    const unregister = registerLocalWriteSource(sourceId, flushForCurrentRem)
    const handlePageHide = () => {
      flushForCurrentRem()
    }
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushForCurrentRem()
      }
    }

    window.addEventListener('pagehide', handlePageHide)
    document.addEventListener('visibilitychange', handleVisibilityChange)

    return () => {
      flushForCurrentRem()
      window.removeEventListener('pagehide', handlePageHide)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      unregister()
      if (timerRef.current === null && inFlightCountRef.current === 0) {
        setLocalWritePending(sourceId, false)
      }
    }
  }, [remId, sourceId, commitForRem])

  const onFocus = useCallback(() => {
    focusedRef.current = true
  }, [])

  const onBlur = useCallback(() => {
    focusedRef.current = false
    flushNow()
  }, [flushNow])

  const scheduleChange = useCallback(
    (next: string) => {
      latestRef.current = next
      setDraft(next)
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current)
      }
      if (next !== lastCommittedRef.current) {
        setLocalWritePending(sourceId, true)
      }
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null
        void commitForRem(remId)
      }, 160)
    },
    [commitForRem, remId, sourceId],
  )

  return {
    draft,
    onFocus,
    onBlur,
    scheduleChange,
    flushNow,
  }
}
