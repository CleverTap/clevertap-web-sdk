import InstanceStorageManager from '../../../src/util/instanceStorageManager'
import InstanceManager from '../../../src/util/instanceManager'
import { Encryption } from '../../../src/modules/security/Encryption'
import { BLOCK_REQUEST_COOKIE, GCOOKIE_NAME, LCOOKIE_NAME, META_COOKIE, SCOOKIE_PREFIX, WZRK_L_MAX_SIZE_BYTES } from '../../../src/util/constants'
import { clearAllStorage } from './storageTestUtils'

const createStorage = (accountId, isDefault = false) => new InstanceStorageManager(accountId, isDefault, new Encryption())

describe('util/instanceStorageManager', () => {
  beforeEach(clearAllStorage)

  describe('key scoping', () => {
    test('default instance stores keys as KEY:{accountId} (no bare keys)', () => {
      const storage = createStorage('ACC-1', true)
      storage.saveToLSorCookie(GCOOKIE_NAME, 'guid-1')

      expect(localStorage.getItem(GCOOKIE_NAME + ':ACC-1')).not.toBeNull()
      expect(localStorage.getItem(GCOOKIE_NAME)).toBeNull()
      expect(localStorage.getItem('ACC-1:' + GCOOKIE_NAME)).toBeNull()
      expect(storage.readFromLSorCookie(GCOOKIE_NAME)).toBe('guid-1')
    })

    test('non-default instance stores keys as KEY:{accountId}', () => {
      const storage = createStorage('ACC-2', false)
      storage.save('foo', 'bar')

      expect(localStorage.getItem('foo:ACC-2')).toBe('bar')
      expect(localStorage.getItem('foo')).toBeNull()
    })

    test('cookies are suffixed with the account id for the default instance too', () => {
      const storage = createStorage('ACC-1', true)
      storage.createCookie('some_cookie', 'value', 0, window.location.hostname)

      expect(document.cookie).toContain('some_cookie:ACC-1=value')
      expect(storage.readCookie('some_cookie')).toBe('value')
    })

    test('session cookie is stored as WZRK_S:{accountId}', () => {
      const storage = createStorage('ACC-1', true)
      storage.createCookie(SCOOKIE_PREFIX, '{"s":1}', 0, window.location.hostname)

      expect(document.cookie).toContain(SCOOKIE_PREFIX + ':ACC-1=' + encodeURIComponent('{"s":1}'))
      expect(document.cookie).not.toContain(SCOOKIE_PREFIX + '_ACC-1=')
      expect(storage.readCookie(SCOOKIE_PREFIX)).toBe('{"s":1}')
    })

    test('session cookie falls back to the previous WZRK_S_{accountId} name', () => {
      document.cookie = SCOOKIE_PREFIX + '_ACC-1=' + encodeURIComponent('{"s":9}') + '; path=/'
      const storage = createStorage('ACC-1', true)

      expect(storage.readCookie(SCOOKIE_PREFIX)).toBe('{"s":9}')

      storage.removeCookie(SCOOKIE_PREFIX, window.location.hostname)
      expect(storage.readCookie(SCOOKIE_PREFIX)).toBeNull()
    })

    test('two accounts never see each other keys, whichever is the default', () => {
      const first = createStorage('ACC-1', true)
      const second = createStorage('ACC-2', false)
      first.saveToLSorCookie(GCOOKIE_NAME, 'guid-1')
      second.saveToLSorCookie(GCOOKIE_NAME, 'guid-2')

      expect(first.readFromLSorCookie(GCOOKIE_NAME)).toBe('guid-1')
      expect(second.readFromLSorCookie(GCOOKIE_NAME)).toBe('guid-2')

      // The first account is removed and the second one becomes the default
      const promoted = createStorage('ACC-2', true)
      expect(promoted.readFromLSorCookie(GCOOKIE_NAME)).toBe('guid-2')
    })
  })

  describe('account id binding', () => {
    test('does not read or write anything until the account id is known', () => {
      const storage = createStorage(null, true)
      storage.saveToLSorCookie(GCOOKIE_NAME, 'guid-1')
      storage.save('foo', 'bar')
      storage.createCookie('c', 'v', 0, window.location.hostname)

      expect(localStorage.length).toBe(0)
      expect(document.cookie).toBe('')
      expect(storage.read('foo')).toBeNull()
      expect(storage.readFromLSorCookie(GCOOKIE_NAME)).toBeUndefined()
    })

    test('setAccountId binds the account suffix', () => {
      localStorage.setItem(GCOOKIE_NAME + ':ACC-1', encodeURIComponent(JSON.stringify('guid-1')))
      const storage = createStorage(null, true)
      storage.setAccountId('ACC-1')

      expect(storage.readFromLSorCookie(GCOOKIE_NAME)).toBe('guid-1')
    })

    test('setAccountId ignores empty ids', () => {
      const storage = createStorage('ACC-1', true)
      storage.setAccountId(null)
      expect(storage.accountId).toBe('ACC-1')
    })
  })

  describe('legacy fallback (dual read while migrating)', () => {
    test('is off by default: legacy bare keys are not read', () => {
      localStorage.setItem('foo', 'legacy')
      const storage = createStorage('ACC-1', true)
      expect(storage.read('foo')).toBeNull()
    })

    test('reads the legacy key when the scoped one is missing', () => {
      localStorage.setItem('foo', 'legacy')
      const storage = createStorage('ACC-1', true)
      storage.setLegacyFallback(true)
      expect(storage.read('foo')).toBe('legacy')
    })

    test('prefers the scoped key over the legacy one', () => {
      localStorage.setItem('foo', 'legacy')
      localStorage.setItem('foo:ACC-1', 'current')
      const storage = createStorage('ACC-1', true)
      storage.setLegacyFallback(true)
      expect(storage.read('foo')).toBe('current')
    })

    test('reads legacy cookies as well', () => {
      document.cookie = 'legacy_cookie=legacy; domain=' + window.location.hostname + '; path=/'
      const storage = createStorage('ACC-1', true)
      expect(storage.readCookie('legacy_cookie')).toBeNull()
      storage.setLegacyFallback(true)
      expect(storage.readCookie('legacy_cookie')).toBe('legacy')
    })

    test('remove also drops the legacy copy so it cannot resurrect', () => {
      localStorage.setItem('foo', 'legacy')
      localStorage.setItem('foo:ACC-1', 'current')
      const storage = createStorage('ACC-1', true)
      storage.setLegacyFallback(true)
      storage.remove('foo')
      expect(storage.read('foo')).toBeNull()
    })
  })

  describe('v3.2.x {accountId}:KEY fallback (dual read while migrating)', () => {
    test('is off by default', () => {
      localStorage.setItem('ACC-1:foo', 'old')
      document.cookie = 'ACC-1:old_cookie=old; path=/'
      const storage = createStorage('ACC-1')
      expect(storage.read('foo')).toBeNull()
      expect(storage.readCookie('old_cookie')).toBeNull()
    })

    test('reads the {accountId}:KEY key and cookie when the scoped one is missing', () => {
      localStorage.setItem('ACC-1:foo', 'old')
      document.cookie = 'ACC-1:old_cookie=old; path=/'
      const storage = createStorage('ACC-1')
      storage.setPrefixedFallback(true)
      expect(storage.read('foo')).toBe('old')
      expect(storage.readCookie('old_cookie')).toBe('old')
    })

    test('prefers the scoped key, and is tried before the bare legacy key', () => {
      localStorage.setItem('foo', 'legacy')
      localStorage.setItem('ACC-1:foo', 'old')
      const storage = createStorage('ACC-1', true)
      storage.setLegacyFallback(true)
      storage.setPrefixedFallback(true)
      expect(storage.read('foo')).toBe('old')
      localStorage.setItem('foo:ACC-1', 'current')
      expect(storage.read('foo')).toBe('current')
    })

    test('remove also drops the {accountId}:KEY copy', () => {
      localStorage.setItem('ACC-1:foo', 'old')
      localStorage.setItem('foo:ACC-1', 'current')
      const storage = createStorage('ACC-1')
      storage.setPrefixedFallback(true)
      storage.remove('foo')
      expect(storage.read('foo')).toBeNull()
    })
  })

  describe('blockRequest state', () => {
    test('is persisted per instance under its own scoped key', () => {
      const first = new InstanceManager('ACC-1', false)
      first.storage = createStorage('ACC-1')
      const second = new InstanceManager('ACC-2', false)
      second.storage = createStorage('ACC-2')

      first.state.blockRequest = true

      expect(first.state.blockRequest).toBe(true)
      expect(second.state.blockRequest).toBe(false)
      expect(localStorage.getItem(BLOCK_REQUEST_COOKIE + ':ACC-1')).not.toBeNull()
      expect(localStorage.getItem(BLOCK_REQUEST_COOKIE + ':ACC-2')).toBeNull()
    })

    test('is kept in memory until the storage is bound to an account', () => {
      const manager = new InstanceManager(null, true)
      manager.storage = createStorage(null, true)
      manager.state.blockRequest = true
      expect(manager.state.blockRequest).toBe(true)
      expect(localStorage.length).toBe(0)
    })
  })

  describe('meta props', () => {
    test('are scoped to the account', () => {
      const first = createStorage('ACC-1', true)
      const second = createStorage('ACC-2')
      first.setMetaProp('sc', 5)
      second.setMetaProp('sc', 1)

      expect(first.getMetaProp('sc')).toBe(5)
      expect(second.getMetaProp('sc')).toBe(1)
      expect(localStorage.getItem(META_COOKIE)).toBeNull()
    })
  })

  describe('event backup', () => {
    const logger = { debug: jest.fn() }

    afterEach(() => {
      jest.restoreAllMocks()
    })

    test('backupEvent stores the login marker only on login entries', () => {
      const storage = createStorage('ACC-1', true)

      storage.backupEvent({ data: 'q=login', reqNo: 3, eventKey: 'eid-1', isOUL: true }, logger)
      storage.backupEvent({ data: 'q=normal', reqNo: 4, eventKey: 'eid-2' }, logger)

      const map = storage.readFromLSorCookie(LCOOKIE_NAME, { skipCache: true })
      expect(map[3].oul).toBe(true)
      expect(map[4]).not.toHaveProperty('oul')
    })

    test('isBackupEntryOUL reads the entry marker, and OUL_REQUESTS only for entries without an eid', () => {
      const storage = createStorage('ACC-1', true)
      storage.markBackupAsOUL(5)

      expect(storage.isBackupEntryOUL({ q: 'a', eid: 'e1', oul: true }, '9')).toBe(true)
      expect(storage.isBackupEntryOUL({ q: 'a', eid: 'e1' }, '5')).toBe(false)
      expect(storage.isBackupEntryOUL({ q: 'a' }, '5')).toBe(true)
      expect(storage.isBackupEntryOUL({ q: 'a' }, '6')).toBe(false)
    })

    test('backupEvent stores who opted in with an opt-in entry only', () => {
      const storage = createStorage('ACC-1', true)

      storage.backupEvent({ data: 'q=optin', reqNo: 3, eventKey: 'eid-1', isOptIn: true, optInUser: 'guid-A' }, logger)
      storage.backupEvent({ data: 'q=normal', reqNo: 4, eventKey: 'eid-2', optInUser: 'guid-A' }, logger)

      const map = storage.readFromLSorCookie(LCOOKIE_NAME, { skipCache: true })
      expect(map[3]).toEqual(expect.objectContaining({ isOptIn: true, og: 'guid-A' }))
      expect(map[4].og).toBeUndefined()
      expect(map[4].isOptIn).toBeUndefined()
    })

    test('backupEvent returns true when the entry is stored', () => {
      const storage = createStorage('ACC-1', true)

      expect(storage.backupEvent({ data: 'q=1', reqNo: 3, eventKey: 'eid-1' }, logger)).toBe(true)
      expect(storage.readFromLSorCookie(LCOOKIE_NAME, { skipCache: true })[3]).toEqual(expect.objectContaining({ q: 'q=1', eid: 'eid-1' }))
    })

    test('backupEvent returns false when the storage write throws', () => {
      const storage = createStorage('ACC-1', true)
      jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new DOMException('full', 'QuotaExceededError')
      })

      expect(storage.backupEvent({ data: 'q=1', reqNo: 3, eventKey: 'eid-1' }, logger)).toBe(false)
    })

    test('backupEvent returns false when pruning evicts the new entry', () => {
      const storage = createStorage('ACC-1', true)
      const oversized = 'q=' + 'x'.repeat(WZRK_L_MAX_SIZE_BYTES)

      expect(storage.backupEvent({ data: oversized, reqNo: 3, eventKey: 'eid-1' }, logger)).toBe(false)
    })

    test('removeBackup keeps an entry that now holds a different event', () => {
      const storage = createStorage('ACC-1', true)
      storage.backupEvent({ data: 'q=other', reqNo: 3, eventKey: 'eid-other' }, logger)

      storage.removeBackup(3, logger, 'eid-mine')

      expect(storage.readFromLSorCookie(LCOOKIE_NAME, { skipCache: true })[3]).toEqual(expect.objectContaining({ eid: 'eid-other' }))
    })

    test('removeBackup removes the entry when the event key matches', () => {
      const storage = createStorage('ACC-1', true)
      storage.backupEvent({ data: 'q=1', reqNo: 3, eventKey: 'eid-1' }, logger)

      storage.removeBackup(3, logger, 'eid-1')

      expect(storage.readFromLSorCookie(LCOOKIE_NAME, { skipCache: true })[3]).toBeUndefined()
    })

    test('removeBackup removes an older-SDK entry when its derived legacy key matches', () => {
      const storage = createStorage('ACC-1', true)
      storage.saveToLSorCookie(LCOOKIE_NAME, { 3: { q: 'd=1&i=123' } })

      storage.removeBackup(3, logger, 'legacy-3-123')

      expect(storage.readFromLSorCookie(LCOOKIE_NAME, { skipCache: true })[3]).toBeUndefined()
    })

    test('removeBackup keeps an older-SDK entry that is another event under the same rn', () => {
      const storage = createStorage('ACC-1', true)
      storage.saveToLSorCookie(LCOOKIE_NAME, { 3: { q: 'd=2&i=456' } })

      storage.removeBackup(3, logger, 'legacy-3-123')

      expect(storage.readFromLSorCookie(LCOOKIE_NAME, { skipCache: true })[3]).toEqual({ q: 'd=2&i=456' })
    })

    test('removeBackup removes by rn alone when no event key is known', () => {
      const storage = createStorage('ACC-1', true)
      storage.backupEvent({ data: 'q=1', reqNo: 3, eventKey: 'eid-1' }, logger)

      storage.removeBackup(3, logger)

      expect(storage.readFromLSorCookie(LCOOKIE_NAME, { skipCache: true })[3]).toBeUndefined()
    })

    test('a storageOnly read refreshes the cache when nothing is pinned', () => {
      const storage = createStorage('ACC-1', true)
      storage.backupEvent({ data: 'q=1', reqNo: 1, eventKey: 'eid-1' }, logger)
      // Another tab saves a map without event 1
      storage.save(LCOOKIE_NAME, encodeURIComponent(JSON.stringify({})))

      expect(storage.readFromLSorCookie(LCOOKIE_NAME, { storageOnly: true })).toEqual({})
      expect(storage.readFromLSorCookie(LCOOKIE_NAME)).toEqual({})
    })

    describe('cookie mode (no localStorage)', () => {
      const cookieStorage = () => {
        const storage = createStorage('ACC-1', true)
        jest.spyOn(storage, '_isLocalStorageSupported').mockReturnValue(false)
        return storage
      }

      test('backupEvent returns true when the cookie is written', () => {
        const storage = cookieStorage()

        expect(storage.backupEvent({ data: 'q=1', reqNo: 3, eventKey: 'eid-1' }, logger)).toBe(true)
        expect(storage.readFromLSorCookie(LCOOKIE_NAME, { skipCache: true })[3]).toEqual(expect.objectContaining({ q: 'q=1', eid: 'eid-1' }))
      })

      test('backupEvent returns false when the browser drops the cookie', () => {
        const storage = cookieStorage()
        // Browsers ignore cookies over ~4KB without throwing
        jest.spyOn(storage, 'createCookie').mockImplementation(() => {})

        expect(storage.backupEvent({ data: 'q=1', reqNo: 3, eventKey: 'eid-1' }, logger)).toBe(false)
      })

      test('backupEvent returns false when the cookie keeps an older map', () => {
        const storage = cookieStorage()
        expect(storage.backupEvent({ data: 'q=1', reqNo: 3, eventKey: 'eid-1' }, logger)).toBe(true)
        jest.spyOn(storage, 'createCookie').mockImplementation(() => {})

        expect(storage.backupEvent({ data: 'q=2', reqNo: 4, eventKey: 'eid-2' }, logger)).toBe(false)
        // Not in the cookie, but kept in memory so this page can still replay it
        expect(storage.readCookie(LCOOKIE_NAME)).not.toContain('eid-2')
        expect(storage.readFromLSorCookie(LCOOKIE_NAME, { skipCache: true })[4]).toEqual(expect.objectContaining({ eid: 'eid-2' }))
      })

      test('saveToLSorCookie still caches the value when the cookie write is dropped', () => {
        const storage = cookieStorage()
        jest.spyOn(storage, 'createCookie').mockImplementation(() => {})

        expect(storage.saveToLSorCookie(GCOOKIE_NAME, 'guid-1')).toBe(false)
        expect(storage.readFromLSorCookie(GCOOKIE_NAME)).toBe('guid-1')
      })

      describe('when cookie writes are dropped', () => {
        const backupKeys = (storage) => Object.keys(storage.readFromLSorCookie(LCOOKIE_NAME, { skipCache: true }) || {})

        test('fresh reads keep events that did not fit next to an older stored map', () => {
          const storage = cookieStorage()
          storage.backupEvent({ data: 'q=1', reqNo: 1, eventKey: 'eid-1' }, logger)
          jest.spyOn(storage, 'createCookie').mockImplementation(() => {})

          storage.backupEvent({ data: 'q=2', reqNo: 2, eventKey: 'eid-2' }, logger)
          storage.backupEvent({ data: 'q=3', reqNo: 3, eventKey: 'eid-3' }, logger)

          expect(backupKeys(storage)).toEqual(['1', '2', '3'])
        })

        test('remembers which events could not be saved, until the map saves again', () => {
          const storage = cookieStorage()
          storage.backupEvent({ data: 'q=1', reqNo: 1, eventKey: 'eid-1' }, logger)
          const dropWrites = jest.spyOn(storage, 'createCookie').mockImplementation(() => {})
          storage.backupEvent({ data: 'q=2', reqNo: 2, eventKey: 'eid-2' }, logger)

          expect(storage.isUnsavedEvent('eid-1')).toBe(false)
          expect(storage.isUnsavedEvent('eid-2')).toBe(true)

          dropWrites.mockRestore()
          storage.removeBackup(1, logger, 'eid-1') // this save fits, so storage now has eid-2

          expect(storage.isUnsavedEvent('eid-2')).toBe(false)
        })

        test('a storageOnly read returns what other tabs can see and leaves the cached map alone', () => {
          const storage = cookieStorage()
          storage.backupEvent({ data: 'q=1', reqNo: 1, eventKey: 'eid-1' }, logger)
          const dropWrites = jest.spyOn(storage, 'createCookie').mockImplementation(() => {})
          storage.backupEvent({ data: 'q=2', reqNo: 2, eventKey: 'eid-2' }, logger)
          dropWrites.mockRestore()
          // Another tab acknowledges event 1 and saves the map without it
          storage.createCookie(LCOOKIE_NAME, encodeURIComponent(JSON.stringify({})), 0, window.location.hostname)

          expect(storage.readFromLSorCookie(LCOOKIE_NAME, { storageOnly: true })).toEqual({})
          expect(backupKeys(storage)).toEqual(['1', '2'])
        })

        test('backupEvent does not write back an event another tab has acknowledged since', () => {
          const storage = cookieStorage()
          storage.backupEvent({ data: 'q=1', reqNo: 1, eventKey: 'eid-1' }, logger)
          const dropWrites = jest.spyOn(storage, 'createCookie').mockImplementation(() => {})
          storage.backupEvent({ data: 'q=2', reqNo: 2, eventKey: 'eid-2' }, logger)
          dropWrites.mockRestore()
          // Another tab acknowledges event 1 and saves the map without it
          storage.createCookie(LCOOKIE_NAME, encodeURIComponent(JSON.stringify({})), 0, window.location.hostname)

          storage.backupEvent({ data: 'q=3', reqNo: 3, eventKey: 'eid-3' }, logger)

          expect(storage.readFromLSorCookie(LCOOKIE_NAME, { storageOnly: true })).toEqual({
            2: expect.objectContaining({ eid: 'eid-2' }),
            3: expect.objectContaining({ eid: 'eid-3' })
          })
        })

        test('removeBackup does not write back an event another tab has acknowledged since', () => {
          const storage = cookieStorage()
          storage.backupEvent({ data: 'q=1', reqNo: 1, eventKey: 'eid-1' }, logger)
          storage.backupEvent({ data: 'q=2', reqNo: 2, eventKey: 'eid-2' }, logger)
          const dropWrites = jest.spyOn(storage, 'createCookie').mockImplementation(() => {})
          storage.backupEvent({ data: 'q=3', reqNo: 3, eventKey: 'eid-3' }, logger)
          dropWrites.mockRestore()
          // Another tab acknowledges event 1
          storage.createCookie(LCOOKIE_NAME, encodeURIComponent(JSON.stringify({ 2: { q: 'q=2', eid: 'eid-2' } })), 0, window.location.hostname)

          storage.removeBackup(2, logger, 'eid-2')

          expect(storage.readFromLSorCookie(LCOOKIE_NAME, { storageOnly: true })).toEqual({ 3: expect.objectContaining({ eid: 'eid-3' }) })
        })

        test('an unsaved event does not replace an event another tab has since stored under its rn', () => {
          const storage = cookieStorage()
          const dropWrites = jest.spyOn(storage, 'createCookie').mockImplementation(() => {})
          storage.backupEvent({ data: 'q=mine', reqNo: 1, eventKey: 'eid-mine' }, logger)
          dropWrites.mockRestore()
          storage.createCookie(LCOOKIE_NAME, encodeURIComponent(JSON.stringify({ 1: { q: 'q=theirs', ts: Math.floor(Date.now() / 1000), eid: 'eid-theirs' } })), 0, window.location.hostname)

          storage.backupEvent({ data: 'q=2', reqNo: 2, eventKey: 'eid-2' }, logger)

          expect(storage.readFromLSorCookie(LCOOKIE_NAME, { storageOnly: true })[1].eid).toBe('eid-theirs')
        })

        test('removeBackup still removes an event kept only in memory', () => {
          const storage = cookieStorage()
          jest.spyOn(storage, 'createCookie').mockImplementation(() => {})
          storage.backupEvent({ data: 'q=1', reqNo: 1, eventKey: 'eid-1' }, logger)
          storage.backupEvent({ data: 'q=2', reqNo: 2, eventKey: 'eid-2' }, logger)

          storage.removeBackup(1, logger, 'eid-1')

          expect(backupKeys(storage)).toEqual(['2'])
        })

        test('fresh reads go back to storage once a write succeeds', () => {
          const storage = cookieStorage()
          const dropWrites = jest.spyOn(storage, 'createCookie').mockImplementation(() => {})
          storage.backupEvent({ data: 'q=1', reqNo: 1, eventKey: 'eid-1' }, logger)
          dropWrites.mockRestore()
          storage.backupEvent({ data: 'q=2', reqNo: 2, eventKey: 'eid-2' }, logger)

          // Another tab removes event 1
          storage.createCookie(LCOOKIE_NAME, encodeURIComponent(JSON.stringify({ 2: { q: 'q=2' } })), 0, window.location.hostname)

          expect(backupKeys(storage)).toEqual(['2'])
        })

        test('remove clears the fallback so the key is read from storage again', () => {
          const storage = cookieStorage()
          jest.spyOn(storage, 'createCookie').mockImplementation(() => {})
          storage.backupEvent({ data: 'q=1', reqNo: 1, eventKey: 'eid-1' }, logger)

          storage.remove(LCOOKIE_NAME)

          expect(storage.readFromLSorCookie(LCOOKIE_NAME, { skipCache: true })).toBeUndefined()
        })
      })

      test('saveToLSorCookie returns true for a gcookie written as a cookie', () => {
        const storage = cookieStorage()

        expect(storage.saveToLSorCookie(GCOOKIE_NAME, 'guid-1')).toBe(true)
        expect(storage.readFromLSorCookie(GCOOKIE_NAME, { skipCache: true })).toBe('guid-1')
      })
    })
  })
})
