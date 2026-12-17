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

const buildRequestManager = (device = {}) => {
  const mockInstanceManager = createMockInstanceManager()
  const mockDispatcher = createMockDispatcher()

  const rm = new RequestManager({
    logger: {
      debug: jest.fn(),
      error: jest.fn(),
      wzrkError: {}
    },
    account: { id: 'acc1', dataPostURL: 'https://x.com/a' },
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
      expect(mockDispatcher.sendWithLock.mock.calls[0][4]).toEqual(expect.objectContaining({ isOptIn: true }))
      expect(mockDispatcher.sendWithLock.mock.calls[1][4]).toEqual(expect.objectContaining({ isOptIn: false }))
    })

    test('should not leak the opt-in flag to the next request when the opt-in is muted', () => {
      mockInstanceManager.state.isOptInRequest = true
      mockInstanceManager.storage.readFromLSorCookie.mockImplementation((key) => key === MUTE_EXPIRY_KEY ? Date.now() + 60000 : null)

      requestManager.saveAndFireRequest('http://x.com?d=optin', false)

      expect(mockDispatcher.sendWithLock).not.toHaveBeenCalled()
      expect(mockInstanceManager.state.isOptInRequest).toBe(false)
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

    test('should pass isOptIn flag from backup event to sendWithLock on replay', () => {
      mockInstanceManager.storage.readFromLSorCookie.mockReturnValue({
        1: { q: 'optin=1', ts: freshTs(), isOptIn: true }
      })

      requestManager.processBackupEvents()

      expect(mockDispatcher.sendWithLock).toHaveBeenCalledWith('optin=1', false, undefined, undefined, { eventKey: expect.any(String), rn: '1', isOptIn: true })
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

  describe('saveAndFireRequest - offline', () => {
    test('should backup the request without firing when offline', () => {
      mockInstanceManager.state.offline = true

      requestManager.saveAndFireRequest('http://x.com?d=abc', false, false, 'evt')

      expect(mockInstanceManager.storage.backupEvent).toHaveBeenCalled()
      expect(mockDispatcher.sendWithLock).not.toHaveBeenCalled()
    })
  })
})
