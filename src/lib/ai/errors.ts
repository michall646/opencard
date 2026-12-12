import type { AiProviderConfig } from '@/lib/ai/types'

export type AiErrorCode =
  | 'config'
  | 'auth'
  | 'rate_limit'
  | 'not_found'
  | 'bad_request'
  | 'server'
  | 'cors_or_network'
  | 'stream'
  | 'unknown'

export class AiProviderError extends Error {
  readonly code: AiErrorCode
  readonly status?: number

  constructor(message: string, code: AiErrorCode, status?: number) {
    super(message)
    this.name = 'AiProviderError'
    this.code = code
    this.status = status
  }
}

export function isAbortError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false
  const name = (err as { name?: unknown }).name
  return name === 'AbortError'
}

export function normalizeBaseUrl(rawUrl: string): string {
  return rawUrl.trim().replace(/\/+$/, '')
}

export function extractErrorMessageFromBody(rawText: string): string | null {
  const trimmed = rawText.trim()
  if (!trimmed) return null
  try {
    const parsed = JSON.parse(trimmed) as {
      error?: { message?: unknown; type?: unknown } | string
      message?: unknown
      detail?: unknown
    }
    if (typeof parsed.error === 'string' && parsed.error.trim()) {
      return parsed.error.trim()
    }
    if (
      parsed.error &&
      typeof parsed.error === 'object' &&
      typeof parsed.error.message === 'string' &&
      parsed.error.message.trim()
    ) {
      return parsed.error.message.trim()
    }
    if (typeof parsed.message === 'string' && parsed.message.trim()) {
      return parsed.message.trim()
    }
    if (typeof parsed.detail === 'string' && parsed.detail.trim()) {
      return parsed.detail.trim()
    }
  } catch {
    // Plain text response body
  }
  return trimmed.length > 240 ? `${trimmed.slice(0, 240)}...` : trimmed
}

export async function createHttpAiError(
  response: Response,
  providerLabel: string,
): Promise<AiProviderError> {
  let detail: string | null = null
  try {
    const text = await response.text()
    detail = extractErrorMessageFromBody(text)
  } catch {
    detail = null
  }

  const suffix = detail ? `: ${detail}` : ''
  const status = response.status

  if (status === 401 || status === 403) {
    return new AiProviderError(
      `${providerLabel} authentication failed (${status}). Check that your API key is valid and has access to this model${suffix}`,
      'auth',
      status,
    )
  }

  if (status === 429) {
    return new AiProviderError(
      `${providerLabel} rate limit or quota exceeded (429). Wait a moment or check your billing/quota${suffix}`,
      'rate_limit',
      status,
    )
  }

  if (status === 404) {
    return new AiProviderError(
      `${providerLabel} endpoint or model not found (404). Verify your Base URL and model name${suffix}`,
      'not_found',
      status,
    )
  }

  if (status === 400 || status === 422) {
    return new AiProviderError(
      `${providerLabel} rejected the request (${status})${suffix}`,
      'bad_request',
      status,
    )
  }

  if (status >= 500) {
    return new AiProviderError(
      `${providerLabel} server error (${status}). The provider may be experiencing a temporary outage${suffix}`,
      'server',
      status,
    )
  }

  return new AiProviderError(
    `${providerLabel} request failed (${status})${suffix}`,
    'unknown',
    status,
  )
}

function isOllamaUrl(baseUrl: string): boolean {
  return /:11434(\/|$)/i.test(baseUrl)
}

function isLmStudioUrl(baseUrl: string): boolean {
  return /:1234(\/|$)/i.test(baseUrl)
}

function isLocalhostUrl(baseUrl: string): boolean {
  return /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?/i.test(
    baseUrl.trim(),
  )
}

export function normalizeFetchError(
  err: unknown,
  config: AiProviderConfig,
  providerLabel: string,
): Error {
  if (isAbortError(err)) {
    return err instanceof Error ? err : new DOMException('Aborted', 'AbortError')
  }
  if (err instanceof AiProviderError) {
    return err
  }

  const baseUrl = config.baseUrl.trim()
  const isNetworkOrCors =
    err instanceof TypeError ||
    (err instanceof Error &&
      /failed to fetch|networkerror|load failed|cors/i.test(err.message))

  if (isNetworkOrCors) {
    if (config.presetId === 'ollama' || isOllamaUrl(baseUrl)) {
      return new AiProviderError(
        `Could not reach local Ollama at ${baseUrl || 'http://localhost:11434/v1'}. Make sure Ollama is running and allows browser CORS: start it with OLLAMA_ORIGINS="*" ollama serve.`,
        'cors_or_network',
      )
    }

    if (config.presetId === 'lmstudio' || isLmStudioUrl(baseUrl)) {
      return new AiProviderError(
        `Could not reach LM Studio at ${baseUrl || 'http://localhost:1234/v1'}. Start the Local Server and enable CORS in LM Studio settings.`,
        'cors_or_network',
      )
    }

    if (isLocalhostUrl(baseUrl)) {
      return new AiProviderError(
        `Could not reach local endpoint ${baseUrl}. Confirm the local server is running and sends Access-Control-Allow-Origin headers for browser requests.`,
        'cors_or_network',
      )
    }

    if (
      config.presetId === 'opencode-go' ||
      config.presetId === 'opencode' ||
      /opencode\.ai/i.test(baseUrl) ||
      /\/api\/opencode\b/i.test(baseUrl)
    ) {
      return new AiProviderError(
        `Could not reach ${providerLabel} from the browser because opencode.ai blocks direct cross-origin chat requests and static hosts (such as GitHub Pages) do not run the /api/opencode proxy. Run openCard via Vercel, Vite (\`npm run dev\` / \`npm run preview\`), or Docker so the built-in \`/api/opencode\` proxy handles requests, or point Base URL to a CORS-enabled proxy.`,
        'cors_or_network',
      )
    }

    return new AiProviderError(
      `Network or CORS error contacting ${providerLabel}. Check your internet connection and Base URL, or verify the endpoint allows direct browser CORS requests.`,
      'cors_or_network',
    )
  }

  return new AiProviderError(
    err instanceof Error ? err.message : `${providerLabel} request failed.`,
    'unknown',
  )
}
