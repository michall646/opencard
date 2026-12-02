import type { SyncAdapter, WorkspaceSnapshot } from '@/lib/sync/types'

export interface GitHubSyncConfig {
  owner: string
  repo: string
  branch: string
  path: string
  token: string
}

const STORAGE_KEY = 'opencard-sync-github'

export function loadGitHubConfig(): GitHubSyncConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) {
      return {
        owner: '',
        repo: '',
        branch: 'main',
        path: 'opencard-sync.json',
        token: '',
      }
    }
    const parsed = JSON.parse(raw) as Partial<GitHubSyncConfig>
    return {
      owner: parsed.owner?.trim() ?? '',
      repo: parsed.repo?.trim() ?? '',
      branch: parsed.branch?.trim() || 'main',
      path: parsed.path?.trim() || 'opencard-sync.json',
      token: parsed.token?.trim() ?? '',
    }
  } catch {
    return {
      owner: '',
      repo: '',
      branch: 'main',
      path: 'opencard-sync.json',
      token: '',
    }
  }
}

export function saveGitHubConfig(config: GitHubSyncConfig): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(config))
}

function encodeUtf8Base64(text: string): string {
  const bytes = new TextEncoder().encode(text)
  let binary = ''
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i])
  }
  return btoa(binary)
}

function decodeUtf8Base64(base64: string): string {
  const clean = base64.replace(/\s+/g, '')
  const binary = atob(clean)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return new TextDecoder().decode(bytes)
}

export async function testGitHubConnection(
  config: GitHubSyncConfig,
): Promise<{ fullName: string; isPrivate: boolean }> {
  const res = await fetch(
    `https://api.github.com/repos/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}`,
    {
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${config.token}`,
      },
    },
  )

  if (!res.ok) {
    const msg =
      res.status === 401
        ? 'Invalid or expired GitHub token.'
        : res.status === 404
          ? 'Repository not found (or token lacks access).'
          : `GitHub returned HTTP ${res.status}.`
    throw new Error(msg)
  }

  const data = (await res.json()) as { full_name: string; private: boolean }
  return { fullName: data.full_name, isPrivate: data.private }
}

export function createGitHubSyncAdapter(): SyncAdapter {
  return {
    id: 'github',
    name: 'GitHub Repository',
    description:
      'Store and version your encrypted/plain JSON sync file inside your own private GitHub repo.',

    isConfigured() {
      const cfg = loadGitHubConfig()
      return Boolean(cfg.owner && cfg.repo && cfg.token && cfg.path)
    },

    async pull() {
      const cfg = loadGitHubConfig()
      const url = `https://api.github.com/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}/contents/${cfg.path
        .split('/')
        .map(encodeURIComponent)
        .join('/')}?ref=${encodeURIComponent(cfg.branch)}`

      const res = await fetch(url, {
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${cfg.token}`,
        },
      })

      if (res.status === 404) {
        return { snapshot: null, revision: undefined }
      }
      if (!res.ok) {
        throw new Error(`GitHub pull failed (HTTP ${res.status}).`)
      }

      const data = (await res.json()) as {
        sha: string
        content?: string
        download_url?: string | null
      }

      let rawJson: string
      if (data.content) {
        rawJson = decodeUtf8Base64(data.content)
      } else if (data.download_url) {
        const rawRes = await fetch(data.download_url)
        rawJson = await rawRes.text()
      } else {
        throw new Error('GitHub file response had no content.')
      }

      const snapshot = JSON.parse(rawJson) as WorkspaceSnapshot
      return { snapshot, revision: data.sha }
    },

    async push(snapshot, expectedRevision) {
      const cfg = loadGitHubConfig()
      const url = `https://api.github.com/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}/contents/${cfg.path
        .split('/')
        .map(encodeURIComponent)
        .join('/')}`

      const body: Record<string, unknown> = {
        message: `chore(sync): update openCard snapshot (${new Date().toISOString()})`,
        content: encodeUtf8Base64(JSON.stringify(snapshot, null, 2)),
        branch: cfg.branch,
      }
      if (expectedRevision) {
        body.sha = expectedRevision
      }

      const res = await fetch(url, {
        method: 'PUT',
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${cfg.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      })

      if (res.status === 409 || res.status === 422) {
        throw new Error('CONFLICT: Remote file changed on GitHub.')
      }
      if (!res.ok) {
        throw new Error(`GitHub push failed (HTTP ${res.status}).`)
      }
    },
  }
}
