const OPENCODE_ORIGIN = 'https://opencode.ai'

const ALLOWED_PATH_PREFIXES = ['/inference/', '/zen/'] as const

const ALLOWED_REQUEST_HEADERS = [
  'authorization',
  'content-type',
  'accept',
  'x-opencode-session',
  'x-opencode-org-id',
  'x-org-id',
  'x-api-key',
  'anthropic-version',
] as const

const FORWARDED_RESPONSE_HEADERS = [
  'content-type',
  'x-opencode-log-id',
  'retry-after',
] as const

const ALLOWED_CORS_ORIGIN_SET = new Set(['https://michall646.github.io'])

function isAllowedCorsOrigin(origin: string): boolean {
  if (ALLOWED_CORS_ORIGIN_SET.has(origin)) {
    return true
  }
  return /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)
}

function getCorsHeaders(request: Request): Record<string, string> {
  const origin = request.headers.get('origin')?.trim()
  if (!origin || !isAllowedCorsOrigin(origin)) {
    return {}
  }
  return {
    'access-control-allow-origin': origin,
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers':
      'Authorization, Content-Type, Accept, X-Opencode-Session, X-Opencode-Org-Id, X-Org-Id, X-Api-Key, Anthropic-Version',
    'access-control-expose-headers': 'X-Opencode-Log-Id, Retry-After',
    'access-control-max-age': '86400',
    vary: 'Origin',
  }
}

function jsonError(
  message: string,
  status: number,
  extraHeaders: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify({ error: { message } }), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...extraHeaders,
    },
  })
}

export function resolveUpstreamOpenCodeUrl(
  requestUrl: string,
): { ok: true; url: string } | { ok: false; status: number; message: string } {
  let reqUrl: URL
  try {
    reqUrl = new URL(requestUrl)
  } catch {
    return { ok: false, status: 400, message: 'Invalid request URL.' }
  }

  let rawPath = reqUrl.searchParams.get('__opencode_path')
  if (rawPath === null && reqUrl.pathname.startsWith('/api/opencode/')) {
    rawPath = reqUrl.pathname.slice('/api/opencode'.length)
  }

  const trimmed = (rawPath ?? '').trim()
  if (!trimmed) {
    return {
      ok: false,
      status: 400,
      message: 'Missing OpenCode proxy target path.',
    }
  }

  if (trimmed.includes('\\') || trimmed.startsWith('//')) {
    return {
      ok: false,
      status: 403,
      message: 'Disallowed OpenCode proxy target path.',
    }
  }

  const segments = trimmed.split('/')
  if (segments.some((seg) => seg === '..' || seg === '.')) {
    return {
      ok: false,
      status: 403,
      message: 'Disallowed OpenCode proxy target path.',
    }
  }

  let upstreamUrl: URL
  try {
    upstreamUrl = new URL(`/${trimmed.replace(/^\/+/, '')}`, OPENCODE_ORIGIN)
  } catch {
    return {
      ok: false,
      status: 400,
      message: 'Invalid OpenCode proxy target path.',
    }
  }

  if (
    upstreamUrl.origin !== OPENCODE_ORIGIN ||
    !ALLOWED_PATH_PREFIXES.some((prefix) =>
      upstreamUrl.pathname.startsWith(prefix),
    )
  ) {
    return {
      ok: false,
      status: 403,
      message: 'OpenCode proxy path is not in the allowed inference prefixes.',
    }
  }

  for (const [key, value] of reqUrl.searchParams.entries()) {
    if (key === '__opencode_path') continue
    upstreamUrl.searchParams.append(key, value)
  }

  return { ok: true, url: upstreamUrl.toString() }
}

export async function proxyOpenCodeRequest(
  request: Request,
): Promise<Response> {
  const corsHeaders = getCorsHeaders(request)
  const resolved = resolveUpstreamOpenCodeUrl(request.url)
  if (!resolved.ok) {
    return jsonError(resolved.message, resolved.status, corsHeaders)
  }

  const forwardHeaders = new Headers()
  for (const name of ALLOWED_REQUEST_HEADERS) {
    const val = request.headers.get(name)
    if (val) {
      forwardHeaders.set(name, val)
    }
  }

  let body: ArrayBuffer | undefined
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    const buf = await request.arrayBuffer()
    if (buf.byteLength > 0) {
      body = buf
    }
  }

  let upstream: Response
  try {
    upstream = await fetch(resolved.url, {
      method: request.method,
      headers: forwardHeaders,
      body,
    })
  } catch {
    return jsonError('Failed to reach opencode.ai upstream.', 502, corsHeaders)
  }

  const responseHeaders = new Headers(corsHeaders)
  for (const name of FORWARDED_RESPONSE_HEADERS) {
    const val = upstream.headers.get(name)
    if (val) {
      responseHeaders.set(name, val)
    }
  }
  upstream.headers.forEach((value, key) => {
    if (key.toLowerCase().startsWith('x-ratelimit-')) {
      responseHeaders.set(key, value)
    }
  })

  responseHeaders.set('cache-control', 'no-cache, no-transform')
  responseHeaders.set('x-accel-buffering', 'no')

  return new Response(upstream.body, {
    status: upstream.status,
    headers: responseHeaders,
  })
}

export async function GET(request: Request): Promise<Response> {
  return proxyOpenCodeRequest(request)
}

export async function POST(request: Request): Promise<Response> {
  return proxyOpenCodeRequest(request)
}

export async function OPTIONS(request: Request): Promise<Response> {
  return new Response(null, {
    status: 204,
    headers: {
      allow: 'GET, POST, OPTIONS',
      ...getCorsHeaders(request),
    },
  })
}
