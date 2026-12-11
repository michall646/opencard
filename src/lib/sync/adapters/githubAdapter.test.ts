// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  clearGitHubDeltaState,
  createGitHubSyncAdapter,
  DEFAULT_GITHUB_COMMIT_AUTHOR_EMAIL,
  DEFAULT_GITHUB_COMMIT_AUTHOR_NAME,
  GITHUB_COMPACT_DELTA_THRESHOLD,
  loadGitHubConfig,
  resolveGitHubCommitAuthor,
  resolveGitHubSyncPaths,
  saveGitHubConfig,
} from '@/lib/sync/adapters/githubAdapter'
import type {
  IncrementalSyncContext,
  WorkspaceDelta,
  WorkspaceSnapshot,
} from '@/lib/sync/types'
import type { Rem } from '@/types/domain'

function makeRem(id: string, content: string, updatedHlc = '000000010-aaaa'): Rem {
  return {
    id,
    parentId: null,
    orderKey: 'a0',
    type: 'bullet',
    content,
    portalTargetId: null,
    isPinned: false,
    collapsed: false,
    tags: [],
    createdAt: 0,
    updatedHlc,
    deletedAt: null,
  }
}

function makeSnapshot(rems: Rem[]): WorkspaceSnapshot {
  return {
    app: 'openCard',
    version: 1,
    updatedAt: 100,
    deviceId: 'dev-a',
    rems,
    cards: [],
    reviewLogs: [],
    examPlans: [],
    pomoLogs: [],
  }
}

function toBase64(obj: unknown): string {
  return btoa(JSON.stringify(obj))
}

function jsonResponse(
  body: unknown,
  status = 200,
  headers?: Record<string, string>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  })
}

describe('githubAdapter incremental delta sync', () => {
  const fetchMock = vi.fn()

  beforeEach(() => {
    localStorage.clear()
    clearGitHubDeltaState()
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)

    saveGitHubConfig({
      owner: 'alice',
      repo: 'notes',
      branch: 'main',
      path: 'opencard-sync.json',
      token: 'ghp_test',
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('derives sync paths cleanly from legacy file or folder config', () => {
    expect(resolveGitHubSyncPaths('opencard-sync.json')).toEqual({
      syncRoot: 'sync',
      basePath: 'sync/base.json',
      deltasPrefix: 'sync/deltas/',
      mediaPrefix: 'sync/media/',
      legacySnapshotPath: 'opencard-sync.json',
    })
    expect(resolveGitHubSyncPaths('backup/opencard-sync.json')).toEqual({
      syncRoot: 'backup/sync',
      basePath: 'backup/sync/base.json',
      deltasPrefix: 'backup/sync/deltas/',
      mediaPrefix: 'backup/sync/media/',
      legacySnapshotPath: 'backup/opencard-sync.json',
    })
    expect(resolveGitHubSyncPaths('my-vault')).toEqual({
      syncRoot: 'my-vault',
      basePath: 'my-vault/base.json',
      deltasPrefix: 'my-vault/deltas/',
      mediaPrefix: 'my-vault/media/',
      legacySnapshotPath: null,
    })
  })

  it('uses 304 Not Modified on idle check and uploads only a small delta when dirty', async () => {
    localStorage.setItem(
      'opencard-github-delta-state-v1',
      JSON.stringify({
        repoKey: 'alice/notes@main:sync/base.json',
        refEtag: '"etag-1"',
        headCommitSha: 'commit-1',
        baseBlobSha: 'base-sha-1',
        appliedDeltaPaths: [],
        initialized: true,
      }),
    )

    const localSnap = makeSnapshot([makeRem('r1', 'Hello')])
    const clearOutboxEntries = vi.fn().mockResolvedValue(undefined)

    // 1) Idle sync -> 304 Not Modified -> 0 bytes downloaded, 0 uploads
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 304 }))

    const adapter = createGitHubSyncAdapter()
    const idleRes = await adapter.runIncrementalSync!({
      deviceId: 'dev-a',
      exportFullSnapshot: async () => localSnap,
      readOutboxDelta: async () => ({
        delta: {
          app: 'openCard',
          kind: 'delta',
          version: 1,
          id: 'd1',
          createdAt: 1,
          deviceId: 'dev-a',
          rems: [],
          cards: [],
          reviewLogs: [],
          examPlans: [],
          pomoLogs: [],
        },
        outboxEntries: [],
        isEmpty: true,
      }),
      applyRemoteChanges: vi.fn(),
      clearOutboxEntries,
      clearAllOutbox: vi.fn(),
    })

    expect(idleRes.pulled).toBe(false)
    expect(idleRes.pushed).toBe(false)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0]?.[1]?.headers).toMatchObject({
      'If-None-Match': '"etag-1"',
    })

    // 2) Dirty sync on 304 -> uploads ONLY the tiny delta file (no base download!)
    const editedRem = makeRem('r1', 'Edited', '000000020-aaaa')
    const outboxDelta: WorkspaceDelta = {
      app: 'openCard',
      kind: 'delta',
      version: 1,
      id: '000000020-deva',
      createdAt: 20,
      deviceId: 'dev-a',
      rems: [editedRem],
      cards: [],
      reviewLogs: [],
      examPlans: [],
      pomoLogs: [],
    }

    fetchMock
      .mockResolvedValueOnce(new Response(null, { status: 304 }))
      .mockResolvedValueOnce(
        jsonResponse({
          content: { sha: 'delta-blob-1' },
          commit: { sha: 'commit-2' },
        }),
      )

    const pushRes = await adapter.runIncrementalSync!({
      deviceId: 'dev-a',
      exportFullSnapshot: async () => makeSnapshot([editedRem]),
      readOutboxDelta: async () => ({
        delta: outboxDelta,
        outboxEntries: [{ id: 'rems:r1', createdAt: 20 }],
        isEmpty: false,
      }),
      applyRemoteChanges: vi.fn(),
      clearOutboxEntries,
      clearAllOutbox: vi.fn(),
    })

    expect(pushRes.pulled).toBe(false)
    expect(pushRes.pushed).toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(3)
    expect(String(fetchMock.mock.calls[2]?.[0])).toContain(
      '/contents/sync/deltas/000000020-deva.json',
    )
    expect(clearOutboxEntries).toHaveBeenCalledWith([
      { id: 'rems:r1', createdAt: 20 },
    ])
  })

  it('downloads ONLY unseen delta blobs and skips base.json when baseBlobSha matches', async () => {
    localStorage.setItem(
      'opencard-github-delta-state-v1',
      JSON.stringify({
        repoKey: 'alice/notes@main:sync/base.json',
        refEtag: '"etag-old"',
        headCommitSha: 'commit-1',
        baseBlobSha: 'base-sha-unchanged',
        appliedDeltaPaths: ['sync/deltas/000000010-deva.json'],
        initialized: true,
      }),
    )

    const phoneDelta: WorkspaceDelta = {
      app: 'openCard',
      kind: 'delta',
      version: 1,
      id: '000000030-phone',
      createdAt: 30,
      deviceId: 'phone',
      rems: [makeRem('r2', 'From phone', '000000030-bbbb')],
      cards: [],
      reviewLogs: [],
      examPlans: [],
      pomoLogs: [],
    }

    fetchMock
      .mockResolvedValueOnce(
        jsonResponse({ object: { sha: 'commit-2' } }, 200, { ETag: '"etag-2"' }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          sha: 'tree-2',
          tree: [
            { path: 'sync/base.json', sha: 'base-sha-unchanged', type: 'blob' },
            {
              path: 'sync/deltas/000000010-deva.json',
              sha: 'old-delta-sha',
              type: 'blob',
            },
            {
              path: 'sync/deltas/000000030-phone.json',
              sha: 'phone-delta-sha',
              type: 'blob',
            },
          ],
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({ content: toBase64(phoneDelta), encoding: 'base64' }),
      )

    const applyRemoteChanges = vi.fn().mockResolvedValue({
      pulled: true,
      localSnapshot: makeSnapshot([
        makeRem('r1', 'Local'),
        makeRem('r2', 'From phone', '000000030-bbbb'),
      ]),
    })

    const adapter = createGitHubSyncAdapter()
    const res = await adapter.runIncrementalSync!({
      deviceId: 'dev-a',
      exportFullSnapshot: async () => makeSnapshot([makeRem('r1', 'Local')]),
      readOutboxDelta: async () => ({
        delta: {
          app: 'openCard',
          kind: 'delta',
          version: 1,
          id: 'empty',
          createdAt: 0,
          deviceId: 'dev-a',
          rems: [],
          cards: [],
          reviewLogs: [],
          examPlans: [],
          pomoLogs: [],
        },
        outboxEntries: [],
        isEmpty: true,
      }),
      applyRemoteChanges,
      clearOutboxEntries: vi.fn(),
      clearAllOutbox: vi.fn(),
    })

    expect(res.pulled).toBe(true)
    expect(res.pushed).toBe(false)
    // Only 3 calls: ref -> tree -> 1 unseen delta blob (NO base.json blob fetch!)
    expect(fetchMock).toHaveBeenCalledTimes(3)
    expect(String(fetchMock.mock.calls[2]?.[0])).toContain(
      '/git/blobs/phone-delta-sha',
    )
    expect(applyRemoteChanges).toHaveBeenCalledWith({
      baseSnapshot: null,
      deltas: [phoneDelta],
    })
  })

  it('compacts deltas atomically into base.json once threshold is reached', async () => {
    const existingDeltas = Array.from(
      { length: GITHUB_COMPACT_DELTA_THRESHOLD },
      (_, idx) => ({
        path: `sync/deltas/${String(idx).padStart(9, '0')}-deva.json`,
        sha: `delta-sha-${idx}`,
        type: 'blob' as const,
      }),
    )

    localStorage.setItem(
      'opencard-github-delta-state-v1',
      JSON.stringify({
        repoKey: 'alice/notes@main:sync/base.json',
        refEtag: '"etag-old"',
        headCommitSha: 'commit-29',
        baseBlobSha: 'base-sha-1',
        appliedDeltaPaths: existingDeltas.map((d) => d.path),
        initialized: true,
      }),
    )

    const mergedSnap = makeSnapshot([makeRem('r1', 'Compacted')])

    fetchMock
      // 1. GET ref
      .mockResolvedValueOnce(
        jsonResponse({ object: { sha: 'commit-30' } }, 200, { ETag: '"etag-30"' }),
      )
      // 2. GET tree (contains 30 already-applied deltas + base.json)
      .mockResolvedValueOnce(
        jsonResponse({
          sha: 'tree-30',
          tree: [
            { path: 'sync/base.json', sha: 'base-sha-1', type: 'blob' },
            ...existingDeltas,
          ],
        }),
      )
      // 3. GET commit tree sha for compaction
      .mockResolvedValueOnce(jsonResponse({ tree: { sha: 'tree-30' } }))
      // 4. POST new base blob
      .mockResolvedValueOnce(jsonResponse({ sha: 'new-base-blob-sha' }))
      // 5. POST new tree removing compacted deltas
      .mockResolvedValueOnce(jsonResponse({ sha: 'compacted-tree-sha' }))
      // 6. POST commit
      .mockResolvedValueOnce(jsonResponse({ sha: 'compacted-commit-sha' }))
      // 7. PATCH ref (force: false)
      .mockResolvedValueOnce(jsonResponse({ object: { sha: 'compacted-commit-sha' } }))

    const ctx: IncrementalSyncContext = {
      deviceId: 'dev-a',
      exportFullSnapshot: async () => mergedSnap,
      readOutboxDelta: async () => ({
        delta: {
          app: 'openCard',
          kind: 'delta',
          version: 1,
          id: 'empty',
          createdAt: 0,
          deviceId: 'dev-a',
          rems: [],
          cards: [],
          reviewLogs: [],
          examPlans: [],
          pomoLogs: [],
        },
        outboxEntries: [],
        isEmpty: true,
      }),
      applyRemoteChanges: async () => ({
        pulled: false,
        localSnapshot: mergedSnap,
      }),
      clearOutboxEntries: vi.fn(),
      clearAllOutbox: vi.fn(),
    }

    const adapter = createGitHubSyncAdapter()
    await adapter.runIncrementalSync!(ctx)

    // Verify PATCH ref used force: false
    const patchCall = fetchMock.mock.calls[6]
    expect(String(patchCall?.[0])).toContain('/git/refs/heads/main')
    expect(JSON.parse(String(patchCall?.[1]?.body))).toEqual({
      sha: 'compacted-commit-sha',
      force: false,
    })

    // Verify delta state was updated with compacted baseBlobSha and empty appliedDeltaPaths
    const saved = JSON.parse(
      localStorage.getItem('opencard-github-delta-state-v1')!,
    ) as { baseBlobSha: string; appliedDeltaPaths: string[] }
    expect(saved.baseBlobSha).toBe('new-base-blob-sha')
    expect(saved.appliedDeltaPaths).toEqual([])
  })

  it('uploads immutable media blobs once under sync/media/ and skips re-uploading unchanged assets', async () => {
    localStorage.setItem(
      'opencard-github-delta-state-v1',
      JSON.stringify({
        repoKey: 'alice/notes@main:sync/base.json',
        refEtag: '"etag-1"',
        headCommitSha: 'commit-1',
        baseBlobSha: 'base-sha-1',
        appliedDeltaPaths: [],
        initialized: true,
      }),
    )

    const rem = makeRem('r1', '![Diagram](media:img_abc)')
    const snap = makeSnapshot([rem])
    const asset = {
      id: 'img_abc',
      mimeType: 'image/png',
      dataBase64: 'AQID',
      size: 3,
      width: 100,
      height: 100,
      createdAt: 1,
    }
    const loadMediaAssetsByIds = vi.fn().mockResolvedValue([asset])
    const saveMediaAssets = vi.fn().mockResolvedValue(undefined)

    // 1) Remote tree does NOT have sync/media/img_abc.json -> uploads once
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse({ object: { sha: 'commit-2' } }, 200, { ETag: '"etag-2"' }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          sha: 'tree-2',
          tree: [{ path: 'sync/base.json', sha: 'base-sha-1', type: 'blob' }],
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          content: { sha: 'media-blob-sha' },
          commit: { sha: 'commit-3' },
        }),
      )

    const adapter = createGitHubSyncAdapter()
    const ctx: IncrementalSyncContext = {
      deviceId: 'dev-a',
      exportFullSnapshot: async () => snap,
      readOutboxDelta: async () => ({
        delta: {
          app: 'openCard',
          kind: 'delta',
          version: 1,
          id: 'empty',
          createdAt: 0,
          deviceId: 'dev-a',
          rems: [],
          cards: [],
          reviewLogs: [],
          examPlans: [],
          pomoLogs: [],
        },
        outboxEntries: [],
        isEmpty: true,
      }),
      applyRemoteChanges: async () => ({
        pulled: false,
        localSnapshot: snap,
      }),
      clearOutboxEntries: vi.fn(),
      clearAllOutbox: vi.fn(),
      getReferencedMediaIds: async () => ['img_abc'],
      getLocalMediaIds: async () => ['img_abc'],
      loadMediaAssetsByIds,
      saveMediaAssets,
    }

    const res1 = await adapter.runIncrementalSync!(ctx)
    expect(res1.pushed).toBe(true)
    expect(loadMediaAssetsByIds).toHaveBeenCalledWith(['img_abc'])
    expect(String(fetchMock.mock.calls[2]?.[0])).toContain(
      '/contents/sync/media/img_abc.json',
    )

    // 2) Subsequent sync where remote tree already has sync/media/img_abc.json -> zero media uploads
    loadMediaAssetsByIds.mockClear()
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse({ object: { sha: 'commit-3' } }, 200, { ETag: '"etag-3"' }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          sha: 'tree-3',
          tree: [
            { path: 'sync/base.json', sha: 'base-sha-1', type: 'blob' },
            {
              path: 'sync/media/img_abc.json',
              sha: 'media-blob-sha',
              type: 'blob',
            },
          ],
        }),
      )

    const res2 = await adapter.runIncrementalSync!(ctx)
    expect(res2.pushed).toBe(false)
    expect(loadMediaAssetsByIds).not.toHaveBeenCalled()
  })

  it('persists custom commit author settings and stays backward compatible with legacy configs', () => {
    localStorage.setItem(
      'opencard-sync-github',
      JSON.stringify({
        owner: 'alice',
        repo: 'notes',
        branch: 'main',
        path: 'opencard-sync.json',
        token: 'ghp_legacy',
      }),
    )

    const legacy = loadGitHubConfig()
    expect(legacy.excludeFromContributionStats).toBe(false)
    expect(legacy.commitAuthorName).toBe('')
    expect(legacy.commitAuthorEmail).toBe('')
    expect(resolveGitHubCommitAuthor(legacy)).toBeNull()

    saveGitHubConfig({
      ...legacy,
      excludeFromContributionStats: true,
      commitAuthorName: '  My Notes Bot  ',
      commitAuthorEmail: '  bot@example.invalid  ',
    })

    const loaded = loadGitHubConfig()
    expect(loaded.excludeFromContributionStats).toBe(true)
    expect(loaded.commitAuthorName).toBe('My Notes Bot')
    expect(loaded.commitAuthorEmail).toBe('bot@example.invalid')
    expect(resolveGitHubCommitAuthor(loaded)).toEqual({
      name: 'My Notes Bot',
      email: 'bot@example.invalid',
    })
  })

  it('includes configured commit author in putGitHubFile payloads only when enabled', async () => {
    const adapter = createGitHubSyncAdapter()
    const snap = makeSnapshot([makeRem('r1', 'Note')])

    // 1) Disabled -> omit author
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ content: { sha: 'b1' }, commit: { sha: 'c1' } }),
    )
    await adapter.push(snap)
    const disabledBody = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))
    expect(disabledBody.author).toBeUndefined()

    // 2) Enabled with blank name/email -> default unlinked identity
    saveGitHubConfig({
      owner: 'alice',
      repo: 'notes',
      branch: 'main',
      path: 'opencard-sync.json',
      token: 'ghp_test',
      excludeFromContributionStats: true,
      commitAuthorName: '',
      commitAuthorEmail: '',
    })
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ content: { sha: 'b2' }, commit: { sha: 'c2' } }),
    )
    await adapter.push(snap)
    const defaultEnabledBody = JSON.parse(
      String(fetchMock.mock.calls[1]?.[1]?.body),
    )
    expect(defaultEnabledBody.author).toEqual({
      name: DEFAULT_GITHUB_COMMIT_AUTHOR_NAME,
      email: DEFAULT_GITHUB_COMMIT_AUTHOR_EMAIL,
    })

    // 3) Enabled with custom name/email
    saveGitHubConfig({
      owner: 'alice',
      repo: 'notes',
      branch: 'main',
      path: 'opencard-sync.json',
      token: 'ghp_test',
      excludeFromContributionStats: true,
      commitAuthorName: 'Custom Sync',
      commitAuthorEmail: 'sync@custom.local',
    })
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ content: { sha: 'b3' }, commit: { sha: 'c3' } }),
    )
    await adapter.push(snap)
    const customEnabledBody = JSON.parse(
      String(fetchMock.mock.calls[2]?.[1]?.body),
    )
    expect(customEnabledBody.author).toEqual({
      name: 'Custom Sync',
      email: 'sync@custom.local',
    })
  })

  it('includes configured commit author in compaction commits when enabled and omits when disabled', async () => {
    const existingDeltas = Array.from(
      { length: GITHUB_COMPACT_DELTA_THRESHOLD },
      (_, idx) => ({
        path: `sync/deltas/${String(idx).padStart(9, '0')}-deva.json`,
        sha: `delta-sha-${idx}`,
        type: 'blob' as const,
      }),
    )

    const mergedSnap = makeSnapshot([makeRem('r1', 'Compacted')])

    async function runCompactionAndGetCommitPayload() {
      fetchMock.mockReset()
      localStorage.setItem(
        'opencard-github-delta-state-v1',
        JSON.stringify({
          repoKey: 'alice/notes@main:sync/base.json',
          refEtag: '"etag-old"',
          headCommitSha: 'commit-29',
          baseBlobSha: 'base-sha-1',
          appliedDeltaPaths: existingDeltas.map((d) => d.path),
          initialized: true,
        }),
      )

      fetchMock
        .mockResolvedValueOnce(
          jsonResponse({ object: { sha: 'commit-30' } }, 200, { ETag: '"etag-30"' }),
        )
        .mockResolvedValueOnce(
          jsonResponse({
            sha: 'tree-30',
            tree: [
              { path: 'sync/base.json', sha: 'base-sha-1', type: 'blob' },
              ...existingDeltas,
            ],
          }),
        )
        .mockResolvedValueOnce(jsonResponse({ tree: { sha: 'tree-30' } }))
        .mockResolvedValueOnce(jsonResponse({ sha: 'new-base-blob-sha' }))
        .mockResolvedValueOnce(jsonResponse({ sha: 'compacted-tree-sha' }))
        .mockResolvedValueOnce(jsonResponse({ sha: 'compacted-commit-sha' }))
        .mockResolvedValueOnce(
          jsonResponse({ object: { sha: 'compacted-commit-sha' } }),
        )

      const adapter = createGitHubSyncAdapter()
      await adapter.runIncrementalSync!({
        deviceId: 'dev-a',
        exportFullSnapshot: async () => mergedSnap,
        readOutboxDelta: async () => ({
          delta: {
            app: 'openCard',
            kind: 'delta',
            version: 1,
            id: 'empty',
            createdAt: 0,
            deviceId: 'dev-a',
            rems: [],
            cards: [],
            reviewLogs: [],
            examPlans: [],
            pomoLogs: [],
          },
          outboxEntries: [],
          isEmpty: true,
        }),
        applyRemoteChanges: async () => ({
          pulled: false,
          localSnapshot: mergedSnap,
        }),
        clearOutboxEntries: vi.fn(),
        clearAllOutbox: vi.fn(),
      })

      const commitCall = fetchMock.mock.calls[5]
      expect(String(commitCall?.[0])).toContain('/git/commits')
      return JSON.parse(String(commitCall?.[1]?.body)) as Record<string, unknown>
    }

    // 1) Disabled -> no author
    const disabledCommit = await runCompactionAndGetCommitPayload()
    expect(disabledCommit.author).toBeUndefined()

    // 2) Enabled with defaults
    saveGitHubConfig({
      owner: 'alice',
      repo: 'notes',
      branch: 'main',
      path: 'opencard-sync.json',
      token: 'ghp_test',
      excludeFromContributionStats: true,
    })
    const defaultCommit = await runCompactionAndGetCommitPayload()
    expect(defaultCommit.author).toEqual({
      name: DEFAULT_GITHUB_COMMIT_AUTHOR_NAME,
      email: DEFAULT_GITHUB_COMMIT_AUTHOR_EMAIL,
    })

    // 3) Enabled with custom identity
    saveGitHubConfig({
      owner: 'alice',
      repo: 'notes',
      branch: 'main',
      path: 'opencard-sync.json',
      token: 'ghp_test',
      excludeFromContributionStats: true,
      commitAuthorName: 'Private Vault',
      commitAuthorEmail: 'vault@noreply.local',
    })
    const customCommit = await runCompactionAndGetCommitPayload()
    expect(customCommit.author).toEqual({
      name: 'Private Vault',
      email: 'vault@noreply.local',
    })
  })

  it('prunes orphaned remote media blobs during compaction while preserving referenced media', async () => {
    const existingDeltas = Array.from(
      { length: GITHUB_COMPACT_DELTA_THRESHOLD },
      (_, idx) => ({
        path: `sync/deltas/${String(idx).padStart(9, '0')}-deva.json`,
        sha: `delta-sha-${idx}`,
        type: 'blob' as const,
      }),
    )

    localStorage.setItem(
      'opencard-github-delta-state-v1',
      JSON.stringify({
        repoKey: 'alice/notes@main:sync/base.json',
        refEtag: '"etag-old"',
        headCommitSha: 'commit-29',
        baseBlobSha: 'base-sha-1',
        appliedDeltaPaths: existingDeltas.map((d) => d.path),
        initialized: true,
      }),
    )

    const mergedSnap = makeSnapshot([
      makeRem('r1', '![Keep](media:img_keep)'),
      {
        ...makeRem('r2', '', '000000020-aaaa'),
        deletedAt: 100,
        purgedAt: 200,
      },
    ])

    fetchMock
      .mockResolvedValueOnce(
        jsonResponse({ object: { sha: 'commit-30' } }, 200, { ETag: '"etag-30"' }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          sha: 'tree-30',
          tree: [
            { path: 'sync/base.json', sha: 'base-sha-1', type: 'blob' },
            { path: 'sync/media/img_keep.json', sha: 'media-keep-sha', type: 'blob' },
            { path: 'sync/media/img_orphan.json', sha: 'media-orphan-sha', type: 'blob' },
            ...existingDeltas,
          ],
        }),
      )
      .mockResolvedValueOnce(jsonResponse({ tree: { sha: 'tree-30' } }))
      .mockResolvedValueOnce(jsonResponse({ sha: 'new-base-blob-sha' }))
      .mockResolvedValueOnce(jsonResponse({ sha: 'compacted-tree-sha' }))
      .mockResolvedValueOnce(jsonResponse({ sha: 'compacted-commit-sha' }))
      .mockResolvedValueOnce(
        jsonResponse({ object: { sha: 'compacted-commit-sha' } }),
      )

    const adapter = createGitHubSyncAdapter()
    await adapter.runIncrementalSync!({
      deviceId: 'dev-a',
      exportFullSnapshot: async () => mergedSnap,
      readOutboxDelta: async () => ({
        delta: {
          app: 'openCard',
          kind: 'delta',
          version: 1,
          id: 'empty',
          createdAt: 0,
          deviceId: 'dev-a',
          rems: [],
          cards: [],
          reviewLogs: [],
          examPlans: [],
          pomoLogs: [],
        },
        outboxEntries: [],
        isEmpty: true,
      }),
      applyRemoteChanges: async () => ({
        pulled: false,
        localSnapshot: mergedSnap,
      }),
      clearOutboxEntries: vi.fn(),
      clearAllOutbox: vi.fn(),
      getReferencedMediaIds: async () => ['img_keep'],
      getLocalMediaIds: async () => ['img_keep'],
      loadMediaAssetsByIds: vi.fn(),
      saveMediaAssets: vi.fn(),
    })

    const treeCall = fetchMock.mock.calls[4]
    expect(String(treeCall?.[0])).toContain('/git/trees')
    const treeBody = JSON.parse(String(treeCall?.[1]?.body)) as {
      tree: Array<{ path: string; sha: string | null }>
    }
    expect(treeBody.tree).toContainEqual({
      path: 'sync/media/img_orphan.json',
      mode: '100644',
      type: 'blob',
      sha: null,
    })
    expect(
      treeBody.tree.some((entry) => entry.path === 'sync/media/img_keep.json'),
    ).toBe(false)
  })

  it('skips downloading orphaned media when an incoming delta purges the referencing rem', async () => {
    localStorage.setItem(
      'opencard-github-delta-state-v1',
      JSON.stringify({
        repoKey: 'alice/notes@main:sync/base.json',
        refEtag: '"etag-old"',
        headCommitSha: 'commit-1',
        baseBlobSha: 'base-sha-1',
        appliedDeltaPaths: [],
        initialized: true,
      }),
    )

    const purgedRem: Rem = {
      ...makeRem('r1', '', '000000030-deva'),
      deletedAt: 100,
      purgedAt: 200,
    }
    const purgeDelta: WorkspaceDelta = {
      app: 'openCard',
      kind: 'delta',
      version: 1,
      id: '000000030-deva',
      createdAt: 200,
      deviceId: 'dev-a',
      rems: [purgedRem],
      cards: [],
      reviewLogs: [],
      examPlans: [],
      pomoLogs: [],
    }

    fetchMock
      .mockResolvedValueOnce(
        jsonResponse({ object: { sha: 'commit-2' } }, 200, { ETag: '"etag-2"' }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          sha: 'tree-2',
          tree: [
            { path: 'sync/base.json', sha: 'base-sha-1', type: 'blob' },
            {
              path: 'sync/deltas/000000030-deva.json',
              sha: 'delta-sha-2',
              type: 'blob',
            },
            {
              path: 'sync/media/img_purged.json',
              sha: 'media-purged-sha',
              type: 'blob',
            },
          ],
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({ content: toBase64(purgeDelta), encoding: 'base64' }),
      )

    const saveMediaAssets = vi.fn().mockResolvedValue(undefined)
    let referencedAfterPull: string[] = ['img_purged']
    const applyRemoteChanges = vi.fn().mockImplementation(async () => {
      referencedAfterPull = []
      return {
        pulled: true,
        localSnapshot: makeSnapshot([purgedRem]),
      }
    })

    const adapter = createGitHubSyncAdapter()
    const res = await adapter.runIncrementalSync!({
      deviceId: 'dev-b',
      exportFullSnapshot: async () => makeSnapshot([purgedRem]),
      readOutboxDelta: async () => ({
        delta: {
          app: 'openCard',
          kind: 'delta',
          version: 1,
          id: 'empty',
          createdAt: 0,
          deviceId: 'dev-b',
          rems: [],
          cards: [],
          reviewLogs: [],
          examPlans: [],
          pomoLogs: [],
        },
        outboxEntries: [],
        isEmpty: true,
      }),
      applyRemoteChanges,
      clearOutboxEntries: vi.fn(),
      clearAllOutbox: vi.fn(),
      getReferencedMediaIds: async () => referencedAfterPull,
      getLocalMediaIds: async () => [],
      loadMediaAssetsByIds: vi.fn(),
      saveMediaAssets,
    })

    expect(res.pulled).toBe(true)
    expect(saveMediaAssets).not.toHaveBeenCalled()
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })
})
