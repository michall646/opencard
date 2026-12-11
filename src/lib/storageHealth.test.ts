// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  formatBytes,
  getStorageStatus,
  isQuotaExceededError,
  requestPersistentStorage,
  safeLocalStorageSet,
  subscribeStorageErrors,
} from '@/lib/storageHealth'

describe('storageHealth', () => {
  const originalStorageDescriptor = Object.getOwnPropertyDescriptor(
    Navigator.prototype,
    'storage',
  )

  afterEach(() => {
    if (originalStorageDescriptor) {
      Object.defineProperty(
        Navigator.prototype,
        'storage',
        originalStorageDescriptor,
      )
    } else {
      Object.defineProperty(navigator, 'storage', {
        value: undefined,
        configurable: true,
      })
    }
    vi.restoreAllMocks()
    localStorage.clear()
  })

  describe('isQuotaExceededError', () => {
    it('detects standard, Mozilla, legacy code, Safari message, and nested Dexie quota errors', () => {
      expect(
        isQuotaExceededError(
          new DOMException('Exceeded quota', 'QuotaExceededError'),
        ),
      ).toBe(true)
      expect(
        isQuotaExceededError(
          new DOMException('Reached quota', 'NS_ERROR_DOM_QUOTA_REACHED'),
        ),
      ).toBe(true)
      expect(isQuotaExceededError({ code: 22 })).toBe(true)
      expect(isQuotaExceededError({ code: 1014 })).toBe(true)
      expect(
        isQuotaExceededError(new Error('The quota has been exceeded.')),
      ).toBe(true)
      expect(
        isQuotaExceededError({
          name: 'AbortError',
          message: 'Transaction aborted',
          inner: { name: 'QuotaExceededError', message: 'Disk full' },
        }),
      ).toBe(true)
    })

    it('returns false for non-quota errors', () => {
      expect(isQuotaExceededError(new Error('Network error'))).toBe(false)
      expect(isQuotaExceededError(null)).toBe(false)
    })
  })

  describe('requestPersistentStorage', () => {
    it('returns true when granted and false when denied', async () => {
      const persistMock = vi.fn().mockResolvedValueOnce(true)
      Object.defineProperty(navigator, 'storage', {
        value: { persist: persistMock },
        configurable: true,
      })
      expect(await requestPersistentStorage()).toBe(true)

      persistMock.mockResolvedValueOnce(false)
      expect(await requestPersistentStorage()).toBe(false)
    })

    it('returns null without throwing when StorageManager or persist is unsupported or throws', async () => {
      Object.defineProperty(navigator, 'storage', {
        value: undefined,
        configurable: true,
      })
      expect(await requestPersistentStorage()).toBeNull()

      Object.defineProperty(navigator, 'storage', {
        value: {},
        configurable: true,
      })
      expect(await requestPersistentStorage()).toBeNull()

      Object.defineProperty(navigator, 'storage', {
        value: {
          persist: vi.fn().mockRejectedValue(new Error('Security policy')),
        },
        configurable: true,
      })
      expect(await requestPersistentStorage()).toBeNull()
    })
  })

  describe('getStorageStatus', () => {
    it('reads estimate and persisted status from navigator.storage', async () => {
      Object.defineProperty(navigator, 'storage', {
        value: {
          persisted: vi.fn().mockResolvedValue(true),
          persist: vi.fn(),
          estimate: vi.fn().mockResolvedValue({
            usage: 25 * 1024 * 1024,
            quota: 100 * 1024 * 1024,
          }),
        },
        configurable: true,
      })

      const status = await getStorageStatus()
      expect(status.supported).toBe(true)
      expect(status.persistSupported).toBe(true)
      expect(status.estimateSupported).toBe(true)
      expect(status.persisted).toBe(true)
      expect(status.usageBytes).toBe(25 * 1024 * 1024)
      expect(status.quotaBytes).toBe(100 * 1024 * 1024)
      expect(status.usageRatio).toBeCloseTo(0.25)
    })

    it('returns unsupported snapshot when navigator.storage is missing', async () => {
      Object.defineProperty(navigator, 'storage', {
        value: undefined,
        configurable: true,
      })

      const status = await getStorageStatus()
      expect(status.supported).toBe(false)
      expect(status.persistSupported).toBe(false)
      expect(status.estimateSupported).toBe(false)
      expect(status.persisted).toBeNull()
      expect(status.usageBytes).toBeNull()
      expect(status.quotaBytes).toBeNull()
      expect(status.usageRatio).toBeNull()
    })
  })

  describe('formatBytes', () => {
    it('formats bytes cleanly across B, KB, MB, and GB', () => {
      expect(formatBytes(0)).toBe('0 B')
      expect(formatBytes(2048)).toBe('2 KB')
      expect(formatBytes(10 * 1024 * 1024)).toBe('10 MB')
      expect(formatBytes(2 * 1024 * 1024 * 1024)).toBe('2 GB')
    })
  })

  describe('safeLocalStorageSet', () => {
    it('reports quota errors to subscribers without throwing when setItem fails with QuotaExceededError', () => {
      const listener = vi.fn()
      const unsubscribe = subscribeStorageErrors(listener)

      const setItemSpy = vi
        .spyOn(Storage.prototype, 'setItem')
        .mockImplementation(() => {
          throw new DOMException('Quota exceeded', 'QuotaExceededError')
        })

      try {
        const res = safeLocalStorageSet('test-key', 'large-payload', {
          reportQuota: true,
          context: 'storage',
        })
        expect(res.ok).toBe(false)
        expect(res.quotaExceeded).toBe(true)
        expect(listener).toHaveBeenCalledTimes(1)
        expect(listener).toHaveBeenCalledWith({
          kind: 'quota',
          message: expect.stringContaining('Browser storage is full'),
        })
      } finally {
        setItemSpy.mockRestore()
        unsubscribe()
      }
    })
  })
})
