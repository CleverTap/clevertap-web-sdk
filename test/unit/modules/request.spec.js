import 'regenerator-runtime/runtime'
import { MUTE_EXPIRY_KEY, OPTOUT_COOKIE_ENDSWITH } from '../../../src/util/constants'
import RequestManager from '../../../src/modules/request'
import { isMuted } from '../../../src/util/storage'

jest.enableAutomock().unmock('../../../src/modules/request').unmock('../../../src/util/constants')
  .unmock('../../../src/util/datatypes').unmock('../../../src/util/backupQueue')
  .unmock('../../../src/util/datetime').unmock('../../../src/util/url')

const createMockInstanceManager = () => ({
  id: 'test',
  isDefault: true,
  state: {
    globalCache: { REQ_N: 0, RESP_N: 0, gcookie: null },
    blockRequest: false,
    offline: false,
    delayEvents: false,
    flutterVersion: null,
    globalEventsMap: undefined,
    isOptInRequest: false
  },
  isOULInProgress: false,
  oulReqN: 0,
  enableFetchApi: false,
  enableEncryptionInTransit: false,
  storage: {
    readFromLSorCookie: jest.fn(),
    saveToLSorCookie: jest.fn(),
    readCookie: jest.fn(),
    getMetaProp: jest.fn(),
    getAndClearMetaProp: jest.fn(),
    setMetaProp: jest.fn(),
    backupEvent: jest.fn(),
    removeBackup: jest.fn(),
    markBackupAsOUL: jest.fn(),
    isBackupOUL: jest.fn(),
    // Same rule as InstanceStorageManager: entries with an eid carry the marker, older ones use isBackupOUL
    isBackupEntryOUL: jest.fn(function (entry, rn) {
      return entry && entry.eid ? entry.oul === true : this.isBackupOUL(parseInt(rn))
    }),
    save: jest.fn(),
    read: jest.fn(),
    _isLocalStorageSupported: jest.fn().mockReturnValue(true)
  }
})

const createMockDispatcher = () => ({
  fireRequest: jest.fn(),
  sendWithLock: jest.fn(),
  api: null,
  clearEITFallback: jest.fn()
})

const buildRequestManager = (device = {}, accountId = 'acc1') => {
  const mockInstanceManager = createMockInstanceManager()
  const mockDispatcher = createMockDispatcher()

  const rm = new RequestManager({
    logger: {
      debug: jest.fn(),
      error: jest.fn(),
      wzrkError: {}
    },
    account: { id: accountId, dataPostURL: 'https://x.com/a' },
    device: { gcookie: null, ...device },
    session: { getSessionCookieObject: jest.fn().mockReturnValue({ s: 's1' }) },
    isPersonalisationActive: () => false,
    instanceManager: mockInstanceManager
  })

  rm.dispatcher = mockDispatcher

  return { requestManager: rm, mockInstanceManager, mockDispatcher }
}

describe('modules/request', function () {
  let requestManager
  let mockInstanceManager
  let mockDispatcher

  beforeEach(() => {
    jest.clearAllMocks()

    const built = buildRequestManager()
    requestManager = built.requestManager
    mockInstanceManager = built.mockInstanceManager
    mockDispatcher = built.mockDispatcher

    mockInstanceManager.state.offline = false
    mockInstanceManager.state.delayEvents = false
    mockInstanceManager.state.blockRequest = false
    mockInstanceManager.state.isOptInRequest = false
    mockInstanceManager.state.globalCache = { REQ_N: 0, RESP_N: 0 }

    window.isOULInProgress = false

    mockInstanceManager.storage.readFromLSorCookie.mockReturnValue(null)
    isMuted.mockReturnValue(false)
  })

  describe('saveAndFireRequest - opt out handling', () => {
    test('should still fire the request (opt-out is handled by RequestDispatcher)', () => {
      const built = buildRequestManager({ gcookie: '123' + OPTOUT_COOKIE_ENDSWITH })
      requestManager = built.requestManager
      mockDispatcher = built.mockDispatcher

      requestManager.saveAndFireRequest('http://x.com?d=abc', false, false, 'evt')

      // Opt-out is now checked in RequestDispatcher.#fireRequest, not in saveAndFireRequest
      expect(mockDispatcher.sendWithLock).toHaveBeenCalled()
    })

    test('should bind the opt-in flag to the next request only', () => {
      mockInstanceManager.state.isOptInRequest = true

      requestManager.saveAndFireRequest('http://x.com?d=optin', false)
      requestManager.saveAndFireRequest('http://x.com?d=normal', false)

      expect(mockInstanceManager.state.isOptInRequest).toBe(false)
      expect(mockInstanceManager.storage.backupEvent.mock.calls[0][4]).toBe(true)
      expect(mockInstanceManager.storage.backupEvent.mock.calls[1][4]).toBe(false)
      expect(mockInstanceManager.storage.backupEvent.mock.calls[1][5]).toBeUndefined()
      expect(mockDispatcher.sendWithLock.mock.calls[0][4]).toEqual(expect.objectContaining({ isOptIn: true }))
      expect(mockDispatcher.sendWithLock.mock.calls[1][4]).toEqual(expect.objectContaining({ isOptIn: false }))
    })

    test('should back up an opt-in with the user who opted in, without the opt-out suffix', () => {
      const built = buildRequestManager({ gcookie: 'guid-A' + OPTOUT_COOKIE_ENDSWITH })
      built.mockInstanceManager.state.globalCache = { REQ_N: 0, RESP_N: 0 }
      built.mockInstanceManager.state.isOptInRequest = true

      built.requestManager.saveAndFireRequest('http://x.com?d=optin', false)

      expect(built.mockInstanceManager.storage.backupEvent.mock.calls[0][5]).toBe('guid-A')
    })

    test('should not leak the opt-in flag to the next request when the opt-in is muted', () => {
      mockInstanceManager.state.isOptInRequest = true
      mockInstanceManager.storage.readFromLSorCookie.mockImplementation((key) => key === MUTE_EXPIRY_KEY ? Date.now() + 60000 : null)

      requestManager.saveAndFireRequest('http://x.com?d=optin', false)

      expect(mockDispatcher.sendWithLock).not.toHaveBeenCalled()
      expect(mockInstanceManager.state.isOptInRequest).toBe(false)
    })

    test('should store the login marker on the backup entry', () => {
      requestManager.saveAndFireRequest('http://x.com?d=login', false, true)
      requestManager.saveAndFireRequest('http://x.com?d=evt', false, false, 'evt')

      expect(mockInstanceManager.storage.backupEvent.mock.calls[0][6]).toBe(true)
      expect(mockInstanceManager.storage.backupEvent.mock.calls[1][6]).toBe(false)
    })

    test('should pass who opted in with the live send, without the opt-out suffix', () => {
      const built = buildRequestManager({ gcookie: 'guid-A' + OPTOUT_COOKIE_ENDSWITH })
      built.mockInstanceManager.state.globalCache = { REQ_N: 0, RESP_N: 0 }
      built.mockInstanceManager.state.isOptInRequest = true

      built.requestManager.saveAndFireRequest('http://x.com?d=optin', false)

      expect(built.mockDispatcher.sendWithLock.mock.calls[0][4]).toEqual(expect.objectContaining({ isOptIn: true, optInUser: 'guid-A' }))
    })

    test('should record the live login\'s event key as the owner of the login gate', () => {
      requestManager.saveAndFireRequest('http://x.com?d=login', false, true)

      expect(mockInstanceManager.oulEventKey).toBe(mockDispatcher.sendWithLock.mock.calls[0][4].eventKey)
    })

    test('should mark the send as unbacked when the backup write fails', () => {
      mockInstanceManager.storage.backupEvent.mockReturnValue(false)

      requestManager.saveAndFireRequest('http://x.com?d=abc', false, false, 'evt')

      expect(mockDispatcher.sendWithLock.mock.calls[0][4]).toEqual(expect.objectContaining({ isLiveSend: true, unbacked: true }))
    })

    test('should not mark the send as unbacked when the backup write succeeds', () => {
      mockInstanceManager.storage.backupEvent.mockReturnValue(true)

      requestManager.saveAndFireRequest('http://x.com?d=abc', false, false, 'evt')

      expect(mockDispatcher.sendWithLock.mock.calls[0][4]).toEqual(expect.objectContaining({ isLiveSend: true, unbacked: false }))
    })

    test('should pass the request own number as ownReqN', () => {
      requestManager.saveAndFireRequest('http://x.com?d=abc', false, false, 'evt')

      const opts = mockDispatcher.sendWithLock.mock.calls[0][4]
      expect(opts.ownReqN).toEqual(expect.any(Number))
      expect(opts.ownReqN).toBe(opts.rn)
    })

    test('should mark the originating send as a live send', () => {
      const built = buildRequestManager({ gcookie: 'abc123' })
      requestManager = built.requestManager
      mockDispatcher = built.mockDispatcher

      requestManager.saveAndFireRequest('http://x.com?d=abc', false, false, 'evt')

      expect(mockDispatcher.sendWithLock).toHaveBeenCalledWith(
        expect.any(String), false, false, 'evt',
        expect.objectContaining({ eventKey: expect.any(String), isLiveSend: true })
      )
    })

    test('should fire the request as normal when the gcookie does not end with the opt-out suffix', () => {
      const built = buildRequestManager({ gcookie: 'abc123' })
      requestManager = built.requestManager
      mockDispatcher = built.mockDispatcher

      requestManager.saveAndFireRequest('http://x.com?d=abc', false, false, 'evt')

      expect(mockDispatcher.sendWithLock).toHaveBeenCalled()
    })

    test('should fire the request as normal when there is no gcookie yet', () => {
      const built = buildRequestManager({ gcookie: null })
      requestManager = built.requestManager
      mockDispatcher = built.mockDispatcher

      requestManager.saveAndFireRequest('http://x.com?d=abc', false, false, 'evt')

      expect(mockDispatcher.sendWithLock).toHaveBeenCalled()
    })
  })

  describe('saveAndFireRequest - muted SDK', () => {
    test('should drop the request without backing it up when the SDK is muted', () => {
      // Mock mute expiry to a future timestamp
      mockInstanceManager.storage.readFromLSorCookie.mockImplementation((key) => {
        if (key === 'WZRK_MUTE_EXPIRY') return Date.now() + 60000
        return null
      })

      requestManager.saveAndFireRequest('http://x.com?d=abc', false, false, 'evt')

      expect(mockDispatcher.sendWithLock).not.toHaveBeenCalled()
      expect(mockInstanceManager.storage.backupEvent).not.toHaveBeenCalled()
    })
  })

  describe('processBackupEvents', () => {
    const freshTs = () => Math.floor(Date.now() / 1000)

    test('should skip processing entirely when a previous run is already in progress', () => {
      mockInstanceManager.storage.readFromLSorCookie.mockReturnValue({ 1: { q: 'foo=bar', ts: freshTs() } })
      requestManager.processingBackup = true

      requestManager.processBackupEvents()

      expect(mockDispatcher.sendWithLock).not.toHaveBeenCalled()
      expect(requestManager.processingBackup).toBe(true) // left untouched, previous run still owns it
    })

    test('should skip processing when backup events are already processed', () => {
      mockInstanceManager.storage.readFromLSorCookie.mockReturnValue({ 1: { q: 'foo=bar', ts: freshTs() } })
      requestManager.processedBackup = true

      requestManager.processBackupEvents()

      expect(mockDispatcher.sendWithLock).not.toHaveBeenCalled()
      expect(requestManager.processedBackup).toBe(true)
    })

    test('should fire backup events that have a valid query string and clear the in-progress flag', () => {
      mockInstanceManager.storage.readFromLSorCookie.mockReturnValue({ 1: { q: 'foo=bar', ts: freshTs() } })

      requestManager.processBackupEvents()

      expect(mockDispatcher.sendWithLock).toHaveBeenCalledWith('foo=bar', false, undefined, undefined, { eventKey: expect.any(String), rn: '1', isOptIn: false })
      expect(requestManager.processingBackup).toBe(false)
    })

    test('should append session to the request URL without mutating stored backupEvent.q', () => {
      const backupMap = { 1: { q: 'foo=bar', ts: freshTs() } }
      mockInstanceManager.storage.readFromLSorCookie.mockReturnValue(backupMap)
      mockInstanceManager.storage.readCookie.mockReturnValue(JSON.stringify({ s: 'sess123' }))

      requestManager.processBackupEvents()

      expect(mockDispatcher.sendWithLock).toHaveBeenCalledWith('foo=bar&s=sess123', false, undefined, undefined, { eventKey: expect.any(String), rn: '1', isOptIn: false })
      expect(backupMap[1].q).toBe('foo=bar')
    })

    test('should remove malformed backup events (missing q) instead of retrying them forever', () => {
      const malformedEvent = { ts: freshTs() } // no q property and not already fired
      mockInstanceManager.storage.readFromLSorCookie.mockReturnValue({ 1: malformedEvent })

      requestManager.processBackupEvents()

      expect(mockInstanceManager.storage.removeBackup).toHaveBeenCalledWith('1', expect.anything())
      expect(mockDispatcher.sendWithLock).not.toHaveBeenCalled()
    })

    test('should only process OUL backups when oulOnly is true', () => {
      const ts = freshTs()
      mockInstanceManager.storage.readFromLSorCookie.mockReturnValue({
        1: { q: 'oul=1', ts },
        2: { q: 'normal=1', ts }
      })
      mockInstanceManager.storage.isBackupOUL.mockImplementation((idx) => idx === 1)

      requestManager.processBackupEvents(true)

      expect(mockDispatcher.sendWithLock).toHaveBeenCalledTimes(1)
      expect(mockDispatcher.sendWithLock).toHaveBeenCalledWith('oul=1', false, true, undefined, { eventKey: expect.any(String), rn: '1', isOptIn: false })
    })

    test('should do nothing when there is no backup data', () => {
      mockInstanceManager.storage.readFromLSorCookie.mockReturnValue(null)

      requestManager.processBackupEvents()

      expect(mockDispatcher.sendWithLock).not.toHaveBeenCalled()
    })

    test('should derive the same lock key for a legacy backup in every tab', () => {
      const legacyMap = () => ({ 3: { q: 'a=1&i=1700000000&sn=0', ts: freshTs() } })
      const tabA = buildRequestManager()
      const tabB = buildRequestManager()
      tabA.mockInstanceManager.storage.readFromLSorCookie.mockReturnValue(legacyMap())
      tabB.mockInstanceManager.storage.readFromLSorCookie.mockReturnValue(legacyMap())

      tabA.requestManager.processBackupEvents()
      tabB.requestManager.processBackupEvents()

      const keyA = tabA.mockDispatcher.sendWithLock.mock.calls[0][4].eventKey
      const keyB = tabB.mockDispatcher.sendWithLock.mock.calls[0][4].eventKey
      expect(keyA).toBe('legacy-3-1700000000')
      expect(keyB).toBe(keyA)
    })

    test('should derive different lock keys for different legacy backups', () => {
      mockInstanceManager.storage.readFromLSorCookie.mockReturnValue({
        3: { q: 'a=1&i=1700000000&sn=0', ts: freshTs() },
        4: { q: 'b=1&i=1700000000&sn=1', ts: freshTs() }
      })

      requestManager.processBackupEvents()

      const keys = mockDispatcher.sendWithLock.mock.calls.map(c => c[4].eventKey)
      expect(keys).toEqual(['legacy-3-1700000000', 'legacy-4-1700000000'])
    })

    test('should use the stored eid as the lock key when present', () => {
      mockInstanceManager.storage.readFromLSorCookie.mockReturnValue({
        3: { q: 'a=1&i=1700000000&sn=0', ts: freshTs(), eid: '1700000000123-abc123-0' }
      })

      requestManager.processBackupEvents()

      expect(mockDispatcher.sendWithLock.mock.calls[0][4].eventKey).toBe('1700000000123-abc123-0')
    })

    describe('opt-in replay', () => {
      // Whether og still owns the gcookie is decided by the dispatcher when it sends
      const replayLockOpts = (entry) => {
        const built = buildRequestManager({ gcookie: 'guid-B' + OPTOUT_COOKIE_ENDSWITH })
        built.mockInstanceManager.storage.readFromLSorCookie.mockReturnValue({ 1: { q: 'optin=1', ts: freshTs(), ...entry } })
        built.requestManager.processBackupEvents()
        return built.mockDispatcher.sendWithLock.mock.calls[0][4]
      }

      test('should pass the opt-in and who opted in to the dispatcher', () => {
        expect(replayLockOpts({ isOptIn: true, og: 'guid-A' })).toEqual(expect.objectContaining({ isOptIn: true, optInUser: 'guid-A' }))
      })

      test('should pass no owner when the entry does not say who opted in', () => {
        const opts = replayLockOpts({ isOptIn: true })
        expect(opts.isOptIn).toBe(true)
        expect(opts.optInUser).toBeUndefined()
      })
    })

    test('should default isOptIn to false when not present in backup event', () => {
      mockInstanceManager.storage.readFromLSorCookie.mockReturnValue({
        1: { q: 'normal=1', ts: freshTs() }
      })

      requestManager.processBackupEvents()

      expect(mockDispatcher.sendWithLock).toHaveBeenCalledWith('normal=1', false, undefined, undefined, { eventKey: expect.any(String), rn: '1', isOptIn: false })
    })

    test('should continue processing remaining events when one throws', () => {
      mockInstanceManager.storage.readFromLSorCookie.mockReturnValue({
        1: { q: 'good=1', ts: freshTs() },
        2: { q: 'good=2', ts: freshTs() }
      })
      mockDispatcher.sendWithLock
        .mockImplementationOnce(() => { throw new Error('boom') })
        .mockImplementationOnce(() => {})

      requestManager.processBackupEvents()

      expect(mockDispatcher.sendWithLock).toHaveBeenCalledTimes(2)
      expect(requestManager.processingBackup).toBe(false)
      expect(requestManager.processedBackup).toBe(true)
    })

    test('should not fire age-expired backups and persist the pruned map', () => {
      const now = Math.floor(Date.now() / 1000)
      const staleTs = now - (4 * 24 * 60 * 60)
      mockInstanceManager.storage.readFromLSorCookie.mockReturnValue({
        1: { q: 'stale=1', ts: staleTs },
        2: { q: 'fresh=1', ts: now }
      })

      requestManager.processBackupEvents()

      expect(mockDispatcher.sendWithLock).toHaveBeenCalledTimes(1)
      expect(mockDispatcher.sendWithLock).toHaveBeenCalledWith('fresh=1', false, undefined, undefined, { eventKey: expect.any(String), rn: '2', isOptIn: false })
      expect(mockInstanceManager.storage.saveToLSorCookie).toHaveBeenCalledWith(
        'WZRK_L',
        expect.not.objectContaining({ 1: expect.anything() })
      )
    })
  })

  describe('backup reads skip the in-memory cache', () => {
    // Another tab may have changed WZRK_L since this tab cached it
    const cachedOrFresh = (cached, fresh) => (key, skipCache) => key === 'WZRK_L' ? (skipCache ? fresh : cached) : null

    test('processBackupEvents replays only what is in storage now, not the cached map', () => {
      const now = Math.floor(Date.now() / 1000)
      const cached = { 1: { q: 'sent-by-other-tab', ts: now }, 2: { q: 'still-pending', ts: now } }
      const fresh = { 2: { q: 'still-pending', ts: now } }
      mockInstanceManager.storage.readFromLSorCookie.mockImplementation(cachedOrFresh(cached, fresh))

      requestManager.processBackupEvents()

      expect(mockDispatcher.sendWithLock).toHaveBeenCalledTimes(1)
      expect(mockDispatcher.sendWithLock).toHaveBeenCalledWith('still-pending', false, undefined, undefined, expect.objectContaining({ rn: '2' }))
    })

    test('processBackupEvents does not write removed entries back when pruning', () => {
      const now = Math.floor(Date.now() / 1000)
      const cached = { 1: { q: 'sent-by-other-tab', ts: now }, 2: { q: 'expired', ts: 0 } }
      const fresh = { 2: { q: 'expired', ts: 0 } }
      mockInstanceManager.storage.readFromLSorCookie.mockImplementation(cachedOrFresh(cached, fresh))

      requestManager.processBackupEvents()

      expect(mockInstanceManager.storage.saveToLSorCookie).toHaveBeenCalledWith('WZRK_L', {})
    })

    test('saveAndFireRequest skips request numbers another tab has already stored', () => {
      const fresh = {}
      for (let i = 1; i <= 1000; i++) {
        fresh[i] = { q: 'other-tab-' + i }
      }
      mockInstanceManager.storage.readFromLSorCookie.mockImplementation(cachedOrFresh(null, fresh))

      requestManager.saveAndFireRequest('http://x.com?d=abc', false, false, 'evt')

      const reqN = mockInstanceManager.storage.backupEvent.mock.calls[0][1]
      expect(reqN).toBeGreaterThan(1000)
    })
  })

  describe('tab lock for login replays', () => {
    const now = () => Math.floor(Date.now() / 1000)
    let queryResult

    // Each test uses its own account: the tab lock is taken once per account for the module's life
    let accountSeq = 0
    const build = () => {
      const built = buildRequestManager({}, 'tab-acc-' + (accountSeq++))
      built.mockInstanceManager.state.globalCache = { REQ_N: 0, RESP_N: 0 }
      return built
    }

    beforeEach(() => {
      queryResult = Promise.resolve({ held: [], pending: [] })
      Object.defineProperty(global.navigator, 'locks', {
        value: { request: jest.fn(() => new Promise(() => {})), query: jest.fn(() => queryResult) },
        configurable: true
      })
    })

    afterEach(() => {
      delete global.navigator.locks
    })

    const flush = async () => {
      for (let i = 0; i < 5; i++) await Promise.resolve()
    }

    // This tab's id, read from the event key it gives a new request
    const ownTabId = (built) => {
      built.requestManager.saveAndFireRequest('http://x.com?d=abc', true, false, 'evt')
      return built.mockInstanceManager.storage.backupEvent.mock.calls[0][3].split('-')[1]
    }

    const withLoginBackup = (built, eid) => {
      built.mockInstanceManager.storage.readFromLSorCookie.mockImplementation((key) => key === 'WZRK_L' ? { 7: { q: 'login', ts: now(), eid, oul: true } } : null)
      built.mockInstanceManager.storage.isBackupOUL.mockImplementation((rn) => rn === 7)
    }

    test('saveAndFireRequest takes this tab\'s lock once, before backing up', () => {
      const built = build()

      built.requestManager.saveAndFireRequest('http://x.com?d=1', true, false, 'evt')
      built.requestManager.saveAndFireRequest('http://x.com?d=2', true, false, 'evt')

      const tabLockCalls = navigator.locks.request.mock.calls.filter(([name]) => name.startsWith('CT_TAB_'))
      expect(tabLockCalls).toHaveLength(1)
      expect(tabLockCalls[0][0]).toMatch(/^CT_TAB_tab-acc-\d+_/)
      expect(navigator.locks.request.mock.invocationCallOrder[0]).toBeLessThan(built.mockInstanceManager.storage.backupEvent.mock.invocationCallOrder[0])
    })

    test('skips a login created by another tab that is still open', async () => {
      const built = build()
      withLoginBackup(built, '123-othertab-0')
      const accountId = 'tab-acc-' + (accountSeq - 1)
      queryResult = Promise.resolve({ held: [{ name: 'CT_TAB_' + accountId + '_othertab' }], pending: [] })

      built.requestManager.processBackupEvents()
      await flush()

      expect(built.mockDispatcher.sendWithLock).not.toHaveBeenCalled()
      expect(built.requestManager.processedBackup).toBe(true)
      expect(built.requestManager.processingBackup).toBe(false)
    })

    test('skips it when that tab has only requested its lock so far', async () => {
      const built = build()
      const accountId = 'tab-acc-' + (accountSeq - 1)
      withLoginBackup(built, '123-othertab-0')
      queryResult = Promise.resolve({ held: [], pending: [{ name: 'CT_TAB_' + accountId + '_othertab' }] })

      built.requestManager.processBackupEvents()
      await flush()

      expect(built.mockDispatcher.sendWithLock).not.toHaveBeenCalled()
    })

    test('replays a login whose tab has closed', async () => {
      const built = build()
      withLoginBackup(built, '123-othertab-0')

      built.requestManager.processBackupEvents()
      await flush()

      expect(built.mockDispatcher.sendWithLock).toHaveBeenCalledWith('login', false, true, undefined, expect.objectContaining({ eventKey: '123-othertab-0', rn: '7' }))
    })

    test('replays everything when the open tabs cannot be listed', async () => {
      const built = build()
      withLoginBackup(built, '123-othertab-0')
      queryResult = Promise.reject(new Error('query failed'))

      built.requestManager.processBackupEvents()
      await flush()

      expect(built.mockDispatcher.sendWithLock).toHaveBeenCalledTimes(1)
    })

    test('replays this tab\'s own login without looking up open tabs', () => {
      const built = build()
      const tabId = ownTabId(built)
      built.mockDispatcher.sendWithLock.mockClear()
      withLoginBackup(built, '123-' + tabId + '-0')

      built.requestManager.processBackupEvents()

      expect(navigator.locks.query).not.toHaveBeenCalled()
      expect(built.mockDispatcher.sendWithLock).toHaveBeenCalledTimes(1)
    })

    test('replays an older-SDK login (no event key) without looking up open tabs', () => {
      const built = build()
      withLoginBackup(built, undefined)

      built.requestManager.processBackupEvents()

      expect(navigator.locks.query).not.toHaveBeenCalled()
      expect(built.mockDispatcher.sendWithLock).toHaveBeenCalledTimes(1)
    })

    test('replays another open tab\'s non-login events right away', () => {
      const built = build()
      built.mockInstanceManager.storage.readFromLSorCookie.mockImplementation((key) => key === 'WZRK_L' ? { 7: { q: 'login', ts: now(), eid: '123-othertab-0' } } : null)

      built.requestManager.processBackupEvents()

      expect(navigator.locks.query).not.toHaveBeenCalled()
      expect(built.mockDispatcher.sendWithLock).toHaveBeenCalledWith('login', false, false, undefined, expect.objectContaining({ rn: '7' }))
    })

    // Captures the callback this tab queues on the other tab's lock; calling it means that tab closed
    const skipOpenTabLogin = async (built) => {
      const tabLockName = 'CT_TAB_tab-acc-' + (accountSeq - 1) + '_othertab'
      withLoginBackup(built, '123-othertab-0')
      queryResult = Promise.resolve({ held: [{ name: tabLockName }], pending: [] })
      const onClose = []
      navigator.locks.request.mockImplementation((name, cb) => {
        if (name === tabLockName) onClose.push(cb)
        return new Promise(() => {})
      })
      built.requestManager.processBackupEvents()
      await flush()
      return onClose
    }

    test('replays a skipped login once the tab that created it closes', async () => {
      const built = build()
      const onClose = await skipOpenTabLogin(built)
      expect(built.mockDispatcher.sendWithLock).not.toHaveBeenCalled()
      expect(onClose).toHaveLength(1)

      onClose[0]()

      expect(built.mockDispatcher.sendWithLock).toHaveBeenCalledWith('login', false, true, undefined, expect.objectContaining({ eventKey: '123-othertab-0', rn: '7' }))
    })

    test('does not replay a skipped login the creator sent before closing', async () => {
      const built = build()
      const onClose = await skipOpenTabLogin(built)
      built.mockInstanceManager.storage.readFromLSorCookie.mockReturnValue({})

      onClose[0]()

      expect(built.mockDispatcher.sendWithLock).not.toHaveBeenCalled()
    })

    test('does not replay when the login\'s rn now holds another event', async () => {
      const built = build()
      const onClose = await skipOpenTabLogin(built)
      built.mockInstanceManager.storage.readFromLSorCookie.mockReturnValue({ 7: { q: 'other', ts: now(), eid: '456-othertab-1' } })

      onClose[0]()

      expect(built.mockDispatcher.sendWithLock).not.toHaveBeenCalled()
    })

    test('waits for the creator tab only once per login', async () => {
      const built = build()
      const onClose = await skipOpenTabLogin(built)
      built.requestManager.processedBackup = false
      built.requestManager.processBackupEvents()
      await flush()

      expect(onClose).toHaveLength(1)
    })

    test('reads the login marker from the entry, not this tab\'s cached OUL_REQUESTS', async () => {
      const built = build()
      const accountId = 'tab-acc-' + (accountSeq - 1)
      withLoginBackup(built, '123-othertab-0')
      // This tab's cached list never saw the other tab's login
      built.mockInstanceManager.storage.isBackupOUL.mockReturnValue(false)
      queryResult = Promise.resolve({ held: [{ name: 'CT_TAB_' + accountId + '_othertab' }], pending: [] })

      built.requestManager.processBackupEvents()
      await flush()

      expect(navigator.locks.query).toHaveBeenCalled()
      expect(built.mockDispatcher.sendWithLock).not.toHaveBeenCalled()
    })

    test('does not treat an entry with an event key as a login because OUL_REQUESTS lists its rn', () => {
      const built = build()
      // rn 7 is an old login number in the list, but now holds another tab's ordinary event
      built.mockInstanceManager.storage.readFromLSorCookie.mockImplementation((key) => key === 'WZRK_L' ? { 7: { q: 'evt', ts: now(), eid: '123-othertab-0' } } : null)
      built.mockInstanceManager.storage.isBackupOUL.mockImplementation((rn) => rn === 7)

      built.requestManager.processBackupEvents()

      expect(navigator.locks.query).not.toHaveBeenCalled()
      expect(built.mockDispatcher.sendWithLock).toHaveBeenCalledWith('evt', false, false, undefined, expect.objectContaining({ rn: '7' }))
    })
  })

  describe('saveAndFireRequest - offline', () => {
    test('should backup the request without firing when offline', () => {
      mockInstanceManager.state.offline = true

      requestManager.saveAndFireRequest('http://x.com?d=abc', false, false, 'evt')

      expect(mockInstanceManager.storage.backupEvent).toHaveBeenCalled()
      expect(mockDispatcher.sendWithLock).not.toHaveBeenCalled()
    })
  })
})
