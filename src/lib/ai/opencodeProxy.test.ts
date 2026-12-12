import { afterEach, describe, expect, it, vi } from 'vitest'
import { GET, OPTIONS, POST } from '../../../api/opencode'

describe('api/opencode proxy handler', () => {
  const originalFetch = globalThis.fetch

  afterEach(() => {
    globalThis.fetch = originalFetch
    vi.restoreAllMocks()
  })

  it('forwards POST chat completions via __opencode_path, strips browser headers, and streams SSE headers', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response('data: {"choices":[{"delta":{"content":"Hi"}}]}\n\n', {
        status: 200,
        headers: {
          'content-type': 'text/event-stream; charset=utf-8',
          'x-opencode-log-id': 'log_abc123',
          'x-ratelimit-remaining': '99',
        },
      }),
    )
    globalThis.fetch = fetchMock as unknown as typeof fetch

    const req = new Request(
      'https://opencard.vercel.app/api/opencode?__opencode_path=inference/go/openai/v1/chat/completions&foo=bar',
      {
        method: 'POST',
        headers: {
          authorization: 'Bearer oc_sk_test',
          'content-type': 'application/json',
          'x-opencode-session': 'sess-123',
          origin: 'https://opencard.vercel.app',
          referer: 'https://opencard.vercel.app/',
          cookie: 'session=secret',
        },
        body: JSON.stringify({ model: 'deepseek-v4.1-flash', stream: true }),
      },
    )

    const res = await POST(req)
    expect(res.status).toBe(200)
    expect(await res.text()).toContain('data: {"choices"')
    expect(res.headers.get('x-opencode-log-id')).toBe('log_abc123')
    expect(res.headers.get('x-ratelimit-remaining')).toBe('99')
    expect(res.headers.get('cache-control')).toBe('no-cache, no-transform')
    expect(res.headers.get('x-accel-buffering')).toBe('no')
    expect(res.headers.get('access-control-allow-origin')).toBeNull()

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [upstreamUrl, init] = fetchMock.mock.calls[0] as [
      string,
      RequestInit,
    ]
    expect(upstreamUrl).toBe(
      'https://opencode.ai/inference/go/openai/v1/chat/completions?foo=bar',
    )
    expect(init.method).toBe('POST')

    const forwardedHeaders = init.headers as Headers
    expect(forwardedHeaders.get('authorization')).toBe('Bearer oc_sk_test')
    expect(forwardedHeaders.get('content-type')).toBe('application/json')
    expect(forwardedHeaders.get('x-opencode-session')).toBe('sess-123')
    expect(forwardedHeaders.get('origin')).toBeNull()
    expect(forwardedHeaders.get('referer')).toBeNull()
    expect(forwardedHeaders.get('cookie')).toBeNull()
  })

  it('forwards GET requests using direct /api/opencode/ pathname fallback', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(JSON.stringify({ data: [] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    )
    globalThis.fetch = fetchMock as unknown as typeof fetch

    const req = new Request(
      'https://opencard.vercel.app/api/opencode/inference/go/openai/v1/models',
      { method: 'GET' },
    )

    const res = await GET(req)
    expect(res.status).toBe(200)
    expect(fetchMock).toHaveBeenCalledWith(
      'https://opencode.ai/inference/go/openai/v1/models',
      expect.objectContaining({ method: 'GET' }),
    )
  })

  it('rejects missing or disallowed paths without calling upstream fetch', async () => {
    const fetchMock = vi.fn()
    globalThis.fetch = fetchMock as unknown as typeof fetch

    const cases: Array<{ url: string; expectedStatus: number }> = [
      {
        url: 'https://opencard.vercel.app/api/opencode',
        expectedStatus: 400,
      },
      {
        url: 'https://opencard.vercel.app/api/opencode?__opencode_path=login',
        expectedStatus: 403,
      },
      {
        url: 'https://opencard.vercel.app/api/opencode?__opencode_path=inference/../admin',
        expectedStatus: 403,
      },
      {
        url: 'https://opencard.vercel.app/api/opencode?__opencode_path=//evil.example/inference/x',
        expectedStatus: 403,
      },
    ]

    for (const c of cases) {
      const res = await POST(new Request(c.url, { method: 'POST', body: '{}' }))
      expect(res.status).toBe(c.expectedStatus)
    }

    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('returns 502 JSON error when upstream fetch fails', async () => {
    const fetchMock = vi.fn().mockRejectedValueOnce(new Error('ECONNREFUSED'))
    globalThis.fetch = fetchMock as unknown as typeof fetch

    const res = await POST(
      new Request(
        'https://opencard.vercel.app/api/opencode?__opencode_path=zen/go/v1/chat/completions',
        { method: 'POST', body: '{}' },
      ),
    )

    expect(res.status).toBe(502)
    const body = (await res.json()) as { error?: { message?: string } }
    expect(body.error?.message).toContain('opencode.ai')
  })

  it('responds 204 to OPTIONS with CORS headers for allowed origin', async () => {
    const res = await OPTIONS(
      new Request(
        'https://opencard-lake.vercel.app/api/opencode/inference/go/openai/v1/chat/completions',
        {
          method: 'OPTIONS',
          headers: { origin: 'https://michall646.github.io' },
        },
      ),
    )
    expect(res.status).toBe(204)
    expect(res.headers.get('allow')).toContain('POST')
    expect(res.headers.get('access-control-allow-origin')).toBe(
      'https://michall646.github.io',
    )
    expect(res.headers.get('access-control-allow-headers')).toContain(
      'X-Opencode-Session',
    )
    expect(res.headers.get('vary')).toBe('Origin')
  })

  it('includes CORS headers on POST from allowed origin while stripping Origin upstream, and omits them for untrusted origins', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response('data: [DONE]\n\n', {
        status: 200,
        headers: { 'content-type': 'text/event-stream' },
      }),
    )
    globalThis.fetch = fetchMock as unknown as typeof fetch

    const allowedRes = await POST(
      new Request(
        'https://opencard-lake.vercel.app/api/opencode?__opencode_path=inference/go/openai/v1/chat/completions',
        {
          method: 'POST',
          headers: {
            origin: 'https://michall646.github.io',
            'content-type': 'application/json',
          },
          body: '{}',
        },
      ),
    )
    expect(allowedRes.status).toBe(200)
    expect(allowedRes.headers.get('access-control-allow-origin')).toBe(
      'https://michall646.github.io',
    )
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect((init.headers as Headers).get('origin')).toBeNull()

    const untrustedOptions = await OPTIONS(
      new Request(
        'https://opencard-lake.vercel.app/api/opencode/inference/go/openai/v1/chat/completions',
        {
          method: 'OPTIONS',
          headers: { origin: 'https://evil.example' },
        },
      ),
    )
    expect(untrustedOptions.status).toBe(204)
    expect(
      untrustedOptions.headers.get('access-control-allow-origin'),
    ).toBeNull()
  })
})
