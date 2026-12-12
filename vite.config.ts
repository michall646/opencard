import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin, type ProxyOptions } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

function normalizeBasePath(raw?: string): string {
  const trimmed = (raw ?? '').trim().replace(/^\/+|\/+$/g, '')
  return trimmed ? `/${trimmed}/` : '/'
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

const base = normalizeBasePath(process.env.VITE_BASE_PATH)
const siteUrl = (process.env.VITE_SITE_URL ?? '').trim().replace(/\/+$/, '')

const rewriteStaticHtmlMeta: Plugin = {
  name: 'rewrite-static-html-meta',
  transformIndexHtml: {
    order: 'post',
    handler(html: string): string {
      if (!siteUrl) return html
      const target = `content="${siteUrl}/pwa-512x512.png"`
      return html
        .replaceAll(`content="${base}pwa-512x512.png"`, target)
        .replaceAll('content="/pwa-512x512.png"', target)
    },
  },
}

function createOpenCodeProxy(prefix: string): ProxyOptions {
  const prefixPattern = new RegExp(`^${escapeRegExp(prefix)}`)
  return {
    target: 'https://opencode.ai',
    changeOrigin: true,
    rewrite: (reqPath) => reqPath.replace(prefixPattern, ''),
    configure: (proxy) => {
      proxy.on('proxyReq', (proxyReq) => {
        proxyReq.removeHeader('origin')
        proxyReq.removeHeader('referer')
      })
    },
  }
}

const opencodeProxy: Record<string, ProxyOptions> = {
  '/api/opencode': createOpenCodeProxy('/api/opencode'),
  ...(base !== '/'
    ? {
        [`${base.replace(/\/+$/, '')}/api/opencode`]: createOpenCodeProxy(
          `${base.replace(/\/+$/, '')}/api/opencode`,
        ),
      }
    : {}),
}

export default defineConfig({
  base,
  plugins: [
    react(),
    tailwindcss(),
    rewriteStaticHtmlMeta,
    VitePWA({
      base,
      scope: base,
      registerType: 'prompt',
      includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,ico,woff2,wasm}'],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        navigateFallbackDenylist:
          base === '/'
            ? [/^\/api\//]
            : [/^\/api\//, new RegExp(`^${escapeRegExp(base)}api/`)],
      },
      manifest: {
        id: base,
        name: 'openCard',
        short_name: 'openCard',
        description:
          'Open-source local-first bullet outliner, FSRS spaced repetition, exam & Pomodoro PWA',
        start_url: base,
        scope: base,
        theme_color: '#18181b',
        background_color: '#18181b',
        display: 'standalone',
        icons: [
          {
            src: 'pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: 'pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: 'pwa-maskable-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
          {
            src: 'favicon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any',
          },
        ],
      },
    }),
  ],
  server: {
    proxy: opencodeProxy,
  },
  preview: {
    proxy: opencodeProxy,
  },
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
})
