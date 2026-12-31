import InstanceStorageManager from '../../../src/util/instanceStorageManager'
import InstanceManager from '../../../src/util/instanceManager'
import { Encryption } from '../../../src/modules/security/Encryption'
import { BLOCK_REQUEST_COOKIE, GCOOKIE_NAME, ISOLATE_COOKIE, LRU_CACHE, META_COOKIE, SCOOKIE_PREFIX } from '../../../src/util/constants'
import { clearAllStorage } from './storageTestUtils'

const createStorage = (accountId, isDefault = false) => new InstanceStorageManager(accountId, isDefault, new Encryption())

describe('util/instanceStorageManager', () => {
  beforeEach(clearAllStorage)

  describe('cookie attributes', () => {
    let cookieSetter

    beforeEach(() => {
      cookieSetter = jest.spyOn(document, 'cookie', 'set')
    })

    afterEach(() => {
      cookieSetter.mockRestore()
    })

    const written = () => cookieSetter.mock.calls.map(([cookie]) => cookie)
      .filter(cookie => !cookie.includes('01 Jan 1970'))

    test('createCookie adds SameSite=Strict and Secure', () => {
      createStorage('ACC-1').createCookie('foo', 'bar', 0, window.location.hostname)
      expect(written()).toEqual(['foo:ACC-1=bar; domain=www.example.com; path=/; SameSite=Strict; Secure'])
    })

    test.each([GCOOKIE_NAME, SCOOKIE_PREFIX, LRU_CACHE])('%s and its domain probes have the attributes', (name) => {
      createStorage('ACC-1').createBroadCookie(name, 'value', 60, window.location.hostname)
      // the cookie exists now, so a new page probes the domain with test_ cookies
      createStorage('ACC-1').createBroadCookie(name, 'value', 60, window.location.hostname)

      expect(written().some(cookie => cookie.startsWith('test_' + name))).toBe(true)
      written().forEach(cookie => expect(cookie).toMatch(/; path=\/; SameSite=Strict; Secure$/))
    })

    test('domainSpecification and isolateSubdomain cookies have the attributes', () => {
      createStorage('ACC-1').createBroadCookie(GCOOKIE_NAME, 'guid', 60, window.location.hostname, 2)
      const isolated = createStorage('ACC-2')
      isolated.saveToLSorCookie(ISOLATE_COOKIE, true)
      isolated.createBroadCookie(GCOOKIE_NAME, 'guid', 60, window.location.hostname)

      expect(written()).toHaveLength(2)
      expect(written()[0]).toMatch(/; domain=\.example\.com; path=\/; SameSite=Strict; Secure$/)
      expect(written()[1]).toMatch(/; domain=www\.example\.com; path=\/; SameSite=Strict; Secure$/)
    })

    test('a cookie with the attributes can be removed', () => {
      const storage = createStorage('ACC-1')
      storage.createCookie('foo', 'bar', 60, window.location.hostname)
      expect(storage.readCookie('foo')).toBe('bar')
      storage.removeCookie('foo', window.location.hostname)
      expect(storage.readCookie('foo')).toBeNull()
    })
  })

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
})
