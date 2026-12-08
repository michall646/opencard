import { isAbortError } from '@/lib/ai/errors'
import type {
  AiConnectionTestResult,
  AiProviderAdapter,
  AiProviderConfig,
} from '@/lib/ai/types'

export async function runStreamConnectionTest(
  adapter: AiProviderAdapter,
  config: AiProviderConfig,
  signal?: AbortSignal,
): Promise<AiConnectionTestResult> {
  if (signal?.aborted) {
    return { ok: false, error: 'Connection test canceled.' }
  }

  const startedAt = Date.now()
  const controller = new AbortController()
  const onExternalAbort = () => controller.abort()
  signal?.addEventListener('abort', onExternalAbort, { once: true })

  let receivedChunk = false

  try {
    const stream = adapter.streamChat(
      {
        config,
        messages: [{ role: 'user', content: 'Reply with OK.' }],
        maxTokens: 16,
        temperature: 0,
      },
      controller.signal,
    )

    for await (const chunk of stream) {
      if (chunk.length > 0) {
        receivedChunk = true
        break
      }
    }

    return {
      ok: true,
      latencyMs: Date.now() - startedAt,
      model: config.model.trim(),
    }
  } catch (err) {
    if (isAbortError(err)) {
      if (receivedChunk && !signal?.aborted) {
        return {
          ok: true,
          latencyMs: Date.now() - startedAt,
          model: config.model.trim(),
        }
      }
      return { ok: false, error: 'Connection test canceled.' }
    }
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Connection test failed.',
    }
  } finally {
    controller.abort()
    signal?.removeEventListener('abort', onExternalAbort)
  }
}
