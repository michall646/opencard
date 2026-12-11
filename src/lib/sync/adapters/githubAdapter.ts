import { collectReferencedMediaIds } from '@/lib/media'
import {
  safeLocalStorageGet,
  safeLocalStorageRemove,
  safeLocalStorageSet,
} from '@/lib/storageHealth'
import { notifySyncConfigChange } from '@/lib/sync/syncEvents'
import {
  applyDeltaToSnapshot,
  buildDeltaFromSnapshots,
  hashSnapshot,
  isDeltaEmpty,
} from '@/lib/sync/syncMerge'
import type {
  IncrementalSyncContext,
  SyncAdapter,
  SyncResult,
  WorkspaceDelta,
  WorkspaceSnapshot,
} from '@/lib/sync/types'
import { nextHlc } from '@/lib/tree'
import type { SerializedMediaAsset } from '@/types/domain'

export interface GitHubSyncConfig {
  owner: string
  repo: string
  branch: string
  path: string
  token: string
  excludeFromContributionStats?: boolean
  commitAuthorName?: string
  commitAuthorEmail?: string
}

export const DEFAULT_GITHUB_COMMIT_AUTHOR_NAME = 'openCard Sync'
export const DEFAULT_GITHUB_COMMIT_AUTHOR_EMAIL =
  'opencard-sync@users.noreply.local'

export function resolveGitHubCommitAuthor(
  cfg: GitHubSyncConfig,
): { name: string; email: string } | null {
  if (!cfg.excludeFromContributionStats) return null
  return {
    name: cfg.commitAuthorName?.trim() || DEFAULT_GITHUB_COMMIT_AUTHOR_NAME,
    email: cfg.commitAuthorEmail?.trim() || DEFAULT_GITHUB_COMMIT_AUTHOR_EMAIL,
  }
}

interface GitHubDeltaState {
  repoKey: string
  refEtag: string | null
  headCommitSha: string | null
  baseBlobSha: string | null
  appliedDeltaPaths: string[]
  initialized: boolean
}

interface GitTreeEntry {
  path: string
  sha: string
  type: 'blob' | 'tree' | 'commit'
}

const STORAGE_KEY = 'opencard-sync-github'
const DELTA_STATE_KEY = 'opencard-github-delta-state-v1'
export const GITHUB_COMPACT_DELTA_THRESHOLD = 30

export function loadGitHubConfig(): GitHubSyncConfig {
  try {
    const raw = safeLocalStorageGet(STORAGE_KEY)
    if (!raw) {
      return {
        owner: '',
        repo: '',
        branch: 'main',
        path: 'opencard-sync.json',
        token: '',
        excludeFromContributionStats: false,
        commitAuthorName: '',
        commitAuthorEmail: '',
      }
    }
    const parsed = JSON.parse(raw) as Partial<GitHubSyncConfig>
    return {
      owner: parsed.owner?.trim() ?? '',
      repo: parsed.repo?.trim() ?? '',
      branch: parsed.branch?.trim() || 'main',
      path: parsed.path?.trim() || 'opencard-sync.json',
      token: parsed.token?.trim() ?? '',
      excludeFromContributionStats: Boolean(
        parsed.excludeFromContributionStats,
      ),
      commitAuthorName: parsed.commitAuthorName?.trim() ?? '',
      commitAuthorEmail: parsed.commitAuthorEmail?.trim() ?? '',
    }
  } catch {
    return {
      owner: '',
      repo: '',
      branch: 'main',
      path: 'opencard-sync.json',
      token: '',
      excludeFromContributionStats: false,
      commitAuthorName: '',
      commitAuthorEmail: '',
    }
  }
}

export function saveGitHubConfig(config: GitHubSyncConfig): void {
  safeLocalStorageSet(STORAGE_KEY, JSON.stringify(config), {
    reportQuota: true,
    context: 'sync',
  })
  notifySyncConfigChange()
}

export function resolveGitHubSyncPaths(configuredPath: string): {
  syncRoot: string
  basePath: string
  deltasPrefix: string
  mediaPrefix: string
  legacySnapshotPath: string | null
} {
  const clean = configuredPath.trim().replace(/^\/+|\/+$/g, '')
  if (!clean) {
    return {
      syncRoot: 'sync',
      basePath: 'sync/base.json',
      deltasPrefix: 'sync/deltas/',
      mediaPrefix: 'sync/media/',
      legacySnapshotPath: 'opencard-sync.json',
    }
  }
  if (clean.endsWith('.json')) {
    const slashIdx = clean.lastIndexOf('/')
    const dir = slashIdx >= 0 ? clean.slice(0, slashIdx) : ''
    const syncRoot = dir ? `${dir}/sync` : 'sync'
    return {
      syncRoot,
      basePath: `${syncRoot}/base.json`,
      deltasPrefix: `${syncRoot}/deltas/`,
      mediaPrefix: `${syncRoot}/media/`,
      legacySnapshotPath: clean,
    }
  }
  return {
    syncRoot: clean,
    basePath: `${clean}/base.json`,
    deltasPrefix: `${clean}/deltas/`,
    mediaPrefix: `${clean}/media/`,
    legacySnapshotPath: null,
  }
}

function createEmptyDeltaState(repoKey: string): GitHubDeltaState {
  return {
    repoKey,
    refEtag: null,
    headCommitSha: null,
    baseBlobSha: null,
    appliedDeltaPaths: [],
    initialized: false,
  }
}

function loadGitHubDeltaState(repoKey: string): GitHubDeltaState {
  try {
    const raw = safeLocalStorageGet(DELTA_STATE_KEY)
    if (!raw) return createEmptyDeltaState(repoKey)
    const parsed = JSON.parse(raw) as Partial<GitHubDeltaState>
    if (parsed.repoKey !== repoKey) {
      return createEmptyDeltaState(repoKey)
    }
    return {
      repoKey,
      refEtag: typeof parsed.refEtag === 'string' ? parsed.refEtag : null,
      headCommitSha:
        typeof parsed.headCommitSha === 'string' ? parsed.headCommitSha : null,
      baseBlobSha:
        typeof parsed.baseBlobSha === 'string' ? parsed.baseBlobSha : null,
      appliedDeltaPaths: Array.isArray(parsed.appliedDeltaPaths)
        ? parsed.appliedDeltaPaths.filter((p): p is string => typeof p === 'string')
        : [],
      initialized: Boolean(parsed.initialized),
    }
  } catch {
    return createEmptyDeltaState(repoKey)
  }
}

function saveGitHubDeltaState(state: GitHubDeltaState): void {
  safeLocalStorageSet(DELTA_STATE_KEY, JSON.stringify(state), {
    reportQuota: true,
    context: 'sync',
  })
}

export function clearGitHubDeltaState(): void {
  safeLocalStorageRemove(DELTA_STATE_KEY)
}

function encodeUtf8Base64(text: string): string {
  const bytes = new TextEncoder().encode(text)
  const chunks: string[] = []
  const chunkSize = 0x8000
  for (let i = 0; i < bytes.length; i += chunkSize) {
    chunks.push(String.fromCharCode(...bytes.subarray(i, i + chunkSize)))
  }
  return btoa(chunks.join(''))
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

function encodeRepoPath(filePath: string): string {
  return filePath.split('/').map(encodeURIComponent).join('/')
}

function repoBaseUrl(cfg: GitHubSyncConfig): string {
  return `https://api.github.com/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}`
}

function authHeaders(
  cfg: GitHubSyncConfig,
  extra?: Record<string, string>,
): Record<string, string> {
  return {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${cfg.token}`,
    ...extra,
  }
}

function buildCounts(snapshot: WorkspaceSnapshot): SyncResult['mergedCounts'] {
  return {
    rems: snapshot.rems.filter((r) => r.deletedAt === null).length,
    cards: snapshot.cards.filter((c) => c.deletedAt === null).length,
    reviewLogs: snapshot.reviewLogs.length,
    examPlans: snapshot.examPlans.length,
    pomoLogs: snapshot.pomoLogs.length,
  }
}

async function fetchBranchHead(
  cfg: GitHubSyncConfig,
  etag: string | null,
): Promise<
  | { kind: 'not_modified' }
  | { kind: 'empty' }
  | { kind: 'ok'; commitSha: string; etag: string | null }
> {
  const url = `${repoBaseUrl(cfg)}/git/ref/heads/${encodeRepoPath(cfg.branch)}`
  const res = await fetch(url, {
    headers: authHeaders(cfg, etag ? { 'If-None-Match': etag } : undefined),
  })

  if (res.status === 304) {
    return { kind: 'not_modified' }
  }
  if (res.status === 404 || res.status === 409) {
    return { kind: 'empty' }
  }
  if (!res.ok) {
    throw new Error(`GitHub branch lookup failed (HTTP ${res.status}).`)
  }

  const data = (await res.json()) as { object?: { sha?: string } }
  const commitSha = data.object?.sha
  if (!commitSha) {
    return { kind: 'empty' }
  }
  return {
    kind: 'ok',
    commitSha,
    etag: res.headers.get('ETag'),
  }
}

async function fetchGitTree(
  cfg: GitHubSyncConfig,
  commitOrTreeSha: string,
): Promise<{ treeSha: string; entries: GitTreeEntry[] }> {
  const url = `${repoBaseUrl(cfg)}/git/trees/${encodeURIComponent(commitOrTreeSha)}?recursive=1`
  const res = await fetch(url, { headers: authHeaders(cfg) })
  if (!res.ok) {
    throw new Error(`GitHub tree lookup failed (HTTP ${res.status}).`)
  }
  const data = (await res.json()) as {
    sha: string
    tree?: GitTreeEntry[]
  }
  return {
    treeSha: data.sha,
    entries: Array.isArray(data.tree) ? data.tree : [],
  }
}

async function fetchGitBlobJson<T>(
  cfg: GitHubSyncConfig,
  blobSha: string,
): Promise<T> {
  const url = `${repoBaseUrl(cfg)}/git/blobs/${encodeURIComponent(blobSha)}`
  const res = await fetch(url, { headers: authHeaders(cfg) })
  if (!res.ok) {
    throw new Error(`GitHub blob fetch failed (HTTP ${res.status}).`)
  }
  const data = (await res.json()) as { content?: string; encoding?: string }
  if (!data.content) {
    throw new Error('GitHub blob response had no content.')
  }
  const raw =
    data.encoding === 'utf-8' ? data.content : decodeUtf8Base64(data.content)
  return JSON.parse(raw) as T
}

async function putGitHubFile(params: {
  cfg: GitHubSyncConfig
  filePath: string
  content: string
  message: string
  expectedBlobSha?: string
}): Promise<{ blobSha: string; commitSha: string }> {
  const url = `${repoBaseUrl(params.cfg)}/contents/${encodeRepoPath(params.filePath)}`
  const body: Record<string, unknown> = {
    message: params.message,
    content: encodeUtf8Base64(params.content),
    branch: params.cfg.branch,
  }
  const author = resolveGitHubCommitAuthor(params.cfg)
  if (author) {
    body.author = author
  }
  if (params.expectedBlobSha) {
    body.sha = params.expectedBlobSha
  }

  const res = await fetch(url, {
    method: 'PUT',
    headers: authHeaders(params.cfg, { 'Content-Type': 'application/json' }),
    body: JSON.stringify(body),
  })

  if (res.status === 409 || res.status === 422) {
    throw new Error('CONFLICT: Remote file changed on GitHub.')
  }
  if (!res.ok) {
    throw new Error(`GitHub push failed (HTTP ${res.status}).`)
  }

  const data = (await res.json()) as {
    content?: { sha?: string }
    commit?: { sha?: string }
  }
  return {
    blobSha: data.content?.sha ?? '',
    commitSha: data.commit?.sha ?? '',
  }
}

async function fetchCommitTreeSha(
  cfg: GitHubSyncConfig,
  commitSha: string,
): Promise<string> {
  const url = `${repoBaseUrl(cfg)}/git/commits/${encodeURIComponent(commitSha)}`
  const res = await fetch(url, { headers: authHeaders(cfg) })
  if (!res.ok) {
    throw new Error(`GitHub commit lookup failed (HTTP ${res.status}).`)
  }
  const data = (await res.json()) as { tree?: { sha?: string } }
  if (!data.tree?.sha) {
    throw new Error('GitHub commit response had no tree SHA.')
  }
  return data.tree.sha
}

async function tryCompactGitHubDeltas(params: {
  cfg: GitHubSyncConfig
  basePath: string
  headCommitSha: string
  deltaPathsToRemove: string[]
  mediaPathsToRemove?: string[]
  snapshot: WorkspaceSnapshot
}): Promise<{ baseBlobSha: string; commitSha: string } | null> {
  if (params.deltaPathsToRemove.length === 0 || !params.headCommitSha) {
    return null
  }

  const baseUrl = repoBaseUrl(params.cfg)
  const jsonHeaders = authHeaders(params.cfg, {
    'Content-Type': 'application/json',
  })

  const baseTreeSha = await fetchCommitTreeSha(params.cfg, params.headCommitSha)

  const blobRes = await fetch(`${baseUrl}/git/blobs`, {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify({
      content: JSON.stringify(params.snapshot),
      encoding: 'utf-8',
    }),
  })
  if (!blobRes.ok) return null
  const blobData = (await blobRes.json()) as { sha?: string }
  if (!blobData.sha) return null

  const treeEntries = [
    {
      path: params.basePath,
      mode: '100644',
      type: 'blob',
      sha: blobData.sha,
    },
    ...params.deltaPathsToRemove.map((path) => ({
      path,
      mode: '100644',
      type: 'blob',
      sha: null,
    })),
    ...(params.mediaPathsToRemove ?? []).map((path) => ({
      path,
      mode: '100644',
      type: 'blob',
      sha: null,
    })),
  ]

  const treeRes = await fetch(`${baseUrl}/git/trees`, {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify({
      base_tree: baseTreeSha,
      tree: treeEntries,
    }),
  })
  if (!treeRes.ok) return null
  const treeData = (await treeRes.json()) as { sha?: string }
  if (!treeData.sha) return null

  const commitBody: Record<string, unknown> = {
    message: `chore(sync): compact ${params.deltaPathsToRemove.length} openCard deltas`,
    tree: treeData.sha,
    parents: [params.headCommitSha],
  }
  const author = resolveGitHubCommitAuthor(params.cfg)
  if (author) {
    commitBody.author = author
  }

  const commitRes = await fetch(`${baseUrl}/git/commits`, {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify(commitBody),
  })
  if (!commitRes.ok) return null
  const commitData = (await commitRes.json()) as { sha?: string }
  if (!commitData.sha) return null

  // force: false guarantees we never clobber a concurrent push from another device
  const refRes = await fetch(
    `${baseUrl}/git/refs/heads/${encodeRepoPath(params.cfg.branch)}`,
    {
      method: 'PATCH',
      headers: jsonHeaders,
      body: JSON.stringify({
        sha: commitData.sha,
        force: false,
      }),
    },
  )
  if (!refRes.ok) {
    return null
  }

  return {
    baseBlobSha: blobData.sha,
    commitSha: commitData.sha,
  }
}

export async function testGitHubConnection(
  config: GitHubSyncConfig,
): Promise<{ fullName: string; isPrivate: boolean }> {
  const res = await fetch(
    `https://api.github.com/repos/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}`,
    {
      headers: authHeaders(config),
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

async function syncGitHubMediaAssets(params: {
  cfg: GitHubSyncConfig
  mediaPrefix: string
  blobEntries: GitTreeEntry[]
  ctx: IncrementalSyncContext
  state: GitHubDeltaState
}): Promise<boolean> {
  const { cfg, mediaPrefix, blobEntries, ctx, state } = params
  if (
    !ctx.getReferencedMediaIds ||
    !ctx.getLocalMediaIds ||
    !ctx.loadMediaAssetsByIds ||
    !ctx.saveMediaAssets
  ) {
    return false
  }

  const remoteMediaById = new Map<string, GitTreeEntry>()
  for (const entry of blobEntries) {
    if (entry.path.startsWith(mediaPrefix) && entry.path.endsWith('.json')) {
      const id = entry.path.slice(mediaPrefix.length, -'.json'.length)
      if (id) remoteMediaById.set(id, entry)
    }
  }

  const [referencedIds, localMediaIds] = await Promise.all([
    ctx.getReferencedMediaIds(),
    ctx.getLocalMediaIds(),
  ])
  const localSet = new Set(localMediaIds)

  // Pull referenced media that exists remotely but is missing locally
  const missingLocally = referencedIds.filter(
    (id) => !localSet.has(id) && remoteMediaById.has(id),
  )
  if (missingLocally.length > 0) {
    const downloaded = await Promise.all(
      missingLocally.map((id) =>
        fetchGitBlobJson<SerializedMediaAsset>(
          cfg,
          remoteMediaById.get(id)!.sha,
        ),
      ),
    )
    await ctx.saveMediaAssets(downloaded)
    for (const asset of downloaded) {
      localSet.add(asset.id)
    }
  }

  // Push referenced local media that does not yet exist remotely (immutable content-addressed files)
  const missingRemotely = referencedIds.filter(
    (id) => localSet.has(id) && !remoteMediaById.has(id),
  )
  if (missingRemotely.length === 0) {
    return false
  }

  const assetsToUpload = await ctx.loadMediaAssetsByIds(missingRemotely)
  let pushedAny = false
  for (const asset of assetsToUpload) {
    const mediaPath = `${mediaPrefix}${asset.id}.json`
    const putRes = await putGitHubFile({
      cfg,
      filePath: mediaPath,
      content: JSON.stringify(asset),
      message: `chore(sync): upload media ${asset.id}`,
    })
    if (putRes.commitSha) state.headCommitSha = putRes.commitSha
    state.refEtag = null
    pushedAny = true
  }
  return pushedAny
}

async function runGitHubIncrementalSync(
  ctx: IncrementalSyncContext,
): Promise<SyncResult> {
  const cfg = loadGitHubConfig()
  const paths = resolveGitHubSyncPaths(cfg.path)
  const repoKey = `${cfg.owner}/${cfg.repo}@${cfg.branch}:${paths.basePath}`
  const state = loadGitHubDeltaState(repoKey)

  const outbox = await ctx.readOutboxDelta()
  const head = await fetchBranchHead(
    cfg,
    state.initialized ? state.refEtag : null,
  )

  // Fast path: 304 Not Modified -> 0 bytes downloaded from GitHub
  if (head.kind === 'not_modified') {
    if (outbox.isEmpty) {
      const local = await ctx.exportFullSnapshot()
      return {
        pulled: false,
        pushed: false,
        mergedCounts: buildCounts(local),
        syncedAt: Date.now(),
        syncedHash: hashSnapshot(local),
      }
    }

    const deltaPath = `${paths.deltasPrefix}${outbox.delta.id}.json`
    const putRes = await putGitHubFile({
      cfg,
      filePath: deltaPath,
      content: JSON.stringify(outbox.delta),
      message: `chore(sync): delta ${outbox.delta.id}`,
    })

    let uploadedMedia = false
    if (
      ctx.getReferencedMediaIds &&
      ctx.loadMediaAssetsByIds &&
      state.headCommitSha
    ) {
      const refIds = await ctx.getReferencedMediaIds()
      if (refIds.length > 0) {
        const { entries } = await fetchGitTree(cfg, state.headCommitSha)
        uploadedMedia = await syncGitHubMediaAssets({
          cfg,
          mediaPrefix: paths.mediaPrefix,
          blobEntries: entries.filter((e) => e.type === 'blob'),
          ctx,
          state,
        })
      }
    }

    state.appliedDeltaPaths = [...new Set([...state.appliedDeltaPaths, deltaPath])]
    if (!uploadedMedia && putRes.commitSha) {
      state.headCommitSha = putRes.commitSha
    }
    state.refEtag = null
    saveGitHubDeltaState(state)
    await ctx.clearOutboxEntries(outbox.outboxEntries)

    const local = await ctx.exportFullSnapshot()
    return {
      pulled: false,
      pushed: true,
      mergedCounts: buildCounts(local),
      syncedAt: Date.now(),
      syncedHash: hashSnapshot(local),
    }
  }

  // Empty repository / new branch: write initial compacted base.json
  if (head.kind === 'empty') {
    const local = await ctx.exportFullSnapshot()
    const putRes = await putGitHubFile({
      cfg,
      filePath: paths.basePath,
      content: JSON.stringify(local),
      message: `chore(sync): initialize openCard base snapshot`,
    })

    state.initialized = true
    state.baseBlobSha = putRes.blobSha || null
    state.headCommitSha = putRes.commitSha || null
    state.refEtag = null
    state.appliedDeltaPaths = []

    await syncGitHubMediaAssets({
      cfg,
      mediaPrefix: paths.mediaPrefix,
      blobEntries: [],
      ctx,
      state,
    })

    saveGitHubDeltaState(state)
    await ctx.clearAllOutbox()

    return {
      pulled: false,
      pushed: true,
      mergedCounts: buildCounts(local),
      syncedAt: Date.now(),
      syncedHash: hashSnapshot(local),
    }
  }

  // Head exists and either changed or this device is bootstrapping
  const { entries } = await fetchGitTree(cfg, head.commitSha)
  const blobEntries = entries.filter((e) => e.type === 'blob')

  const baseEntry = blobEntries.find((e) => e.path === paths.basePath) ?? null
  const legacyEntry =
    !baseEntry && paths.legacySnapshotPath
      ? (blobEntries.find((e) => e.path === paths.legacySnapshotPath) ?? null)
      : null
  const remoteDeltaEntries = blobEntries
    .filter(
      (e) => e.path.startsWith(paths.deltasPrefix) && e.path.endsWith('.json'),
    )
    .sort((a, b) => a.path.localeCompare(b.path))

  const needsBaseDownload = Boolean(
    baseEntry && (!state.initialized || state.baseBlobSha !== baseEntry.sha),
  )
  const needsLegacyMigration = Boolean(!baseEntry && legacyEntry)

  const appliedSet = new Set(state.appliedDeltaPaths)
  const unseenDeltaEntries = remoteDeltaEntries.filter(
    (e) => !appliedSet.has(e.path),
  )

  const [downloadedBase, downloadedDeltas] = await Promise.all([
    needsBaseDownload && baseEntry
      ? fetchGitBlobJson<WorkspaceSnapshot>(cfg, baseEntry.sha)
      : needsLegacyMigration && legacyEntry
        ? fetchGitBlobJson<WorkspaceSnapshot>(cfg, legacyEntry.sha)
        : Promise.resolve(null),
    Promise.all(
      unseenDeltaEntries.map((entry) =>
        fetchGitBlobJson<WorkspaceDelta>(cfg, entry.sha),
      ),
    ),
  ])

  const { pulled, localSnapshot } = await ctx.applyRemoteChanges({
    baseSnapshot: downloadedBase,
    deltas: downloadedDeltas,
  })

  // Keep only delta paths that still exist on remote (prunes previously compacted deltas)
  const remoteDeltaPathSet = new Set(remoteDeltaEntries.map((e) => e.path))
  const nextAppliedSet = new Set<string>()
  for (const path of state.appliedDeltaPaths) {
    if (remoteDeltaPathSet.has(path)) nextAppliedSet.add(path)
  }
  for (const entry of unseenDeltaEntries) {
    nextAppliedSet.add(entry.path)
  }

  state.headCommitSha = head.commitSha
  state.refEtag = head.etag
  if (baseEntry) {
    state.baseBlobSha = baseEntry.sha
  }

  let pushed = false
  let pushedDeltaPath: string | null = null

  if (!baseEntry) {
    // Initialize sync/base.json (including one-time migration from legacy opencard-sync.json)
    const putRes = await putGitHubFile({
      cfg,
      filePath: paths.basePath,
      content: JSON.stringify(localSnapshot),
      message: needsLegacyMigration
        ? 'chore(sync): migrate openCard snapshot to incremental base'
        : 'chore(sync): initialize openCard base snapshot',
    })
    state.baseBlobSha = putRes.blobSha || null
    if (putRes.commitSha) state.headCommitSha = putRes.commitSha
    state.refEtag = null
    state.initialized = true
    pushed = true
    await ctx.clearAllOutbox()
  } else if (!state.initialized) {
    // First sync of this device against an existing incremental repo:
    // upload only local records that are absent or strictly newer than remote
    let remoteMerged: WorkspaceSnapshot | null = downloadedBase
    if (remoteMerged) {
      for (const delta of downloadedDeltas) {
        remoteMerged = applyDeltaToSnapshot(remoteMerged, delta)
      }
    }

    const bootstrapDelta = remoteMerged
      ? buildDeltaFromSnapshots(
          localSnapshot,
          remoteMerged,
          ctx.deviceId,
          `${nextHlc()}-${ctx.deviceId.slice(0, 8)}`,
        )
      : outbox.delta

    if (!isDeltaEmpty(bootstrapDelta)) {
      const deltaPath = `${paths.deltasPrefix}${bootstrapDelta.id}.json`
      const putRes = await putGitHubFile({
        cfg,
        filePath: deltaPath,
        content: JSON.stringify(bootstrapDelta),
        message: `chore(sync): delta ${bootstrapDelta.id}`,
      })
      nextAppliedSet.add(deltaPath)
      pushedDeltaPath = deltaPath
      if (putRes.commitSha) state.headCommitSha = putRes.commitSha
      state.refEtag = null
      pushed = true
    }

    state.initialized = true
    await ctx.clearAllOutbox()
  } else if (!outbox.isEmpty) {
    // Ongoing incremental push: upload only the small outbox delta
    const deltaPath = `${paths.deltasPrefix}${outbox.delta.id}.json`
    const putRes = await putGitHubFile({
      cfg,
      filePath: deltaPath,
      content: JSON.stringify(outbox.delta),
      message: `chore(sync): delta ${outbox.delta.id}`,
    })
    nextAppliedSet.add(deltaPath)
    pushedDeltaPath = deltaPath
    if (putRes.commitSha) state.headCommitSha = putRes.commitSha
    state.refEtag = null
    pushed = true
    await ctx.clearOutboxEntries(outbox.outboxEntries)
  }

  // Sync immutable media blobs (pull missing locally, push newly added locally)
  const pushedMedia = await syncGitHubMediaAssets({
    cfg,
    mediaPrefix: paths.mediaPrefix,
    blobEntries,
    ctx,
    state,
  })
  if (pushedMedia) pushed = true

  // Atomic compaction once enough delta files have accumulated
  const allActiveDeltaPaths = [
    ...remoteDeltaEntries.map((e) => e.path),
    ...(pushedDeltaPath ? [pushedDeltaPath] : []),
  ]
  if (
    allActiveDeltaPaths.length >= GITHUB_COMPACT_DELTA_THRESHOLD &&
    state.headCommitSha
  ) {
    const referencedMediaIds = collectReferencedMediaIds(
      localSnapshot.rems,
      localSnapshot.cards,
    )
    const mediaPathsToRemove = blobEntries
      .filter(
        (e) => e.path.startsWith(paths.mediaPrefix) && e.path.endsWith('.json'),
      )
      .filter((e) => {
        const id = e.path.slice(paths.mediaPrefix.length, -'.json'.length)
        return Boolean(id) && !referencedMediaIds.has(id)
      })
      .map((e) => e.path)

    const compacted = await tryCompactGitHubDeltas({
      cfg,
      basePath: paths.basePath,
      headCommitSha: state.headCommitSha,
      deltaPathsToRemove: allActiveDeltaPaths,
      mediaPathsToRemove,
      snapshot: localSnapshot,
    })
    if (compacted) {
      state.baseBlobSha = compacted.baseBlobSha
      state.headCommitSha = compacted.commitSha
      state.refEtag = null
      for (const removed of allActiveDeltaPaths) {
        nextAppliedSet.delete(removed)
      }
    }
  }

  state.appliedDeltaPaths = [...nextAppliedSet]
  saveGitHubDeltaState(state)

  return {
    pulled,
    pushed,
    mergedCounts: buildCounts(localSnapshot),
    syncedAt: Date.now(),
    syncedHash: hashSnapshot(localSnapshot),
  }
}

export function createGitHubSyncAdapter(): SyncAdapter {
  return {
    id: 'github',
    name: 'GitHub Repository',
    description:
      'Store incremental JSON deltas and a compacted base snapshot inside your own private GitHub repo.',

    isConfigured() {
      const cfg = loadGitHubConfig()
      return Boolean(cfg.owner && cfg.repo && cfg.token && cfg.path)
    },

    runIncrementalSync: runGitHubIncrementalSync,

    async pull() {
      const cfg = loadGitHubConfig()
      const url = `${repoBaseUrl(cfg)}/contents/${encodeRepoPath(cfg.path)}?ref=${encodeURIComponent(cfg.branch)}`

      const res = await fetch(url, {
        headers: authHeaders(cfg),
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
      await putGitHubFile({
        cfg,
        filePath: cfg.path,
        content: JSON.stringify(snapshot),
        message: `chore(sync): update openCard snapshot (${new Date().toISOString()})`,
        expectedBlobSha: expectedRevision,
      })
    },
  }
}
