import { describe, expect, it } from 'vitest'
import { isAbortError } from '@/lib/ai/errors'
import { parseSseStream, type SseEvent } from '@/lib/ai/sse'

function streamFromChunks(chunks: Array<string | Uint8Array>): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder()
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(
          typeof chunk === 'string' ? encoder.encode(chunk) : chunk,
        )
      }
      controller.close()
    },
  })
}

async function collectEvents(
  stream: ReadableStream<Uint8Array>,
  signal?: AbortSignal,
): Promise<SseEvent[]> {
  const events: SseEvent[] = []
  for await (const ev of parseSseStream(stream, signal)) {
    events.push(ev)
  }
  return events
}

describe('parseSseStream', () => {
  it('parses standard SSE events with event names, comments, and multi-line data', async () => {
    const stream = streamFromChunks([
      ': OPENROUTER PROCESSING\n\n',
      'event: content_block_delta\ndata: {"text":"Hello"}\n\n',
      'data: line 1\ndata: line 2\n\n',
      'data: [DONE]\n\n',
    ])

    const events = await collectEvents(stream)
    expect(events).toEqual([
      { event: 'content_block_delta', data: '{"text":"Hello"}' },
      { data: 'line 1\nline 2' },
      { data: '[DONE]' },
    ])
  })

  it('handles arbitrary chunk boundaries, CRLF separators, and split multi-byte UTF-8 characters', async () => {
    const encoder = new TextEncoder()
    const emojiBytes = encoder.encode('data: Cześć 🧠\r\n\r\n')
    // Split right in the middle of the multi-byte UTF-8 sequence and CRLF
    const part1 = emojiBytes.slice(0, 9)
    const part2 = emojiBytes.slice(9, 14)
    const part3 = emojiBytes.slice(14)

    const stream = streamFromChunks([
      part1,
      part2,
      part3,
      'data: trailing-without-double-newline',
    ])

    const events = await collectEvents(stream)
    expect(events).toEqual([
      { data: 'Cześć 🧠' },
      { data: 'trailing-without-double-newline' },
    ])
  })

  it('aborts cleanly when signal is already aborted', async () => {
    const controller = new AbortController()
    controller.abort()
    const stream = streamFromChunks(['data: hello\n\n'])

    await expect(collectEvents(stream, controller.signal)).rejects.toSatisfy(
      (err: unknown) => isAbortError(err),
    )
  })

  it('aborts cleanly mid-stream when AbortController triggers', async () => {
    const controller = new AbortController()
    const encoder = new TextEncoder()
    let pushNext: (() => void) | null = null

    const stream = new ReadableStream<Uint8Array>({
      start(ctrl) {
        ctrl.enqueue(encoder.encode('data: first\n\n'))
        pushNext = () => {
          ctrl.enqueue(encoder.encode('data: second\n\n'))
          ctrl.close()
        }
      },
    })

    const received: SseEvent[] = []
    let caught: unknown = null

    try {
      for await (const ev of parseSseStream(stream, controller.signal)) {
        received.push(ev)
        controller.abort()
        // Triggering abort should terminate before reading second chunk
        void pushNext
      }
    } catch (err) {
      caught = err
    }

    expect(received).toEqual([{ data: 'first' }])
    expect(isAbortError(caught)).toBe(true)
  })
})
