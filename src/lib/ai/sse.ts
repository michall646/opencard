export interface SseEvent {
  event?: string
  data: string
}

function createAbortError(): Error {
  try {
    return new DOMException('The operation was aborted.', 'AbortError')
  } catch {
    const err = new Error('The operation was aborted.')
    err.name = 'AbortError'
    return err
  }
}

function parseEventBlock(rawBlock: string): SseEvent | null {
  const lines = rawBlock.split(/\r?\n/)
  let eventName: string | undefined
  const dataLines: string[] = []

  for (const line of lines) {
    if (!line || line.startsWith(':')) {
      // Empty line or SSE comment (e.g. OpenRouter keep-alive comments)
      continue
    }

    const colonIndex = line.indexOf(':')
    const field = colonIndex === -1 ? line : line.slice(0, colonIndex)
    let value = colonIndex === -1 ? '' : line.slice(colonIndex + 1)
    if (value.startsWith(' ')) {
      value = value.slice(1)
    }

    if (field === 'event') {
      eventName = value
    } else if (field === 'data') {
      dataLines.push(value)
    }
  }

  if (dataLines.length === 0) return null
  return {
    ...(eventName ? { event: eventName } : {}),
    data: dataLines.join('\n'),
  }
}

/**
 * Parses a Server-Sent Events (SSE) ReadableStream into structured events.
 * Handles arbitrary UTF-8 and chunk boundaries, CRLF/LF separators,
 * multi-line data fields, comment lines, and AbortSignal cancellation.
 */
export async function* parseSseStream(
  stream: ReadableStream<Uint8Array>,
  signal?: AbortSignal,
): AsyncGenerator<SseEvent, void, unknown> {
  if (signal?.aborted) {
    throw createAbortError()
  }

  const reader = stream.getReader()
  const decoder = new TextDecoder('utf-8')
  let buffer = ''

  const onAbort = () => {
    void reader.cancel().catch(() => {})
  }
  signal?.addEventListener('abort', onAbort, { once: true })

  try {
    while (true) {
      if (signal?.aborted) {
        throw createAbortError()
      }

      const { value, done } = await reader.read()

      if (signal?.aborted) {
        throw createAbortError()
      }

      if (done) {
        buffer += decoder.decode()
        break
      }

      if (value) {
        buffer += decoder.decode(value, { stream: true })
      }

      // Normalize CRLF -> LF for delimiter scanning
      const normalized = buffer.replace(/\r\n/g, '\n')
      const blocks = normalized.split('\n\n')
      buffer = blocks.pop() ?? ''

      for (const block of blocks) {
        const parsed = parseEventBlock(block)
        if (parsed) {
          yield parsed
        }
      }
    }

    if (buffer.trim()) {
      const parsed = parseEventBlock(buffer.replace(/\r\n/g, '\n'))
      if (parsed) {
        yield parsed
      }
    }
  } finally {
    signal?.removeEventListener('abort', onAbort)
    try {
      await reader.cancel()
    } catch {
      // Ignore already-closed stream cancel errors
    }
    reader.releaseLock()
  }
}
