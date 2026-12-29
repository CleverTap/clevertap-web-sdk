import 'regenerator-runtime/runtime'
import { ARP_COOKIE, CT_EIT_FALLBACK, INITIAL_RETRY_DELAY_MS, LCOOKIE_NAME, LOCK_HANDOVER_DELAY_MS, MAX_RETRY_DELAY_MS, MAX_TRIES, MUTE_EXPIRY_KEY, OPTOUT_COOKIE_ENDSWITH, WZRK_FETCH } from '../../../src/util/constants'
import { compressData } from '../../../src/util/encoder'
import RequestDispatcher from '../../../src/util/requestDispatcher'
import { addToURL, getURLParam } from '../../../src/util/url'

const flushPromises = async () => {
  await Promise.resolve()
  await Promise.resolve()
  await Promise.resolve()
}

jest.enableAutomock().unmock('../../../src/util/requestDispatcher').unmock('../../../src/util/constants')
  .unmock('../../../src/util/datatypes').unmock('../../../src/util/backupQueue')
  .unmock('../../../src/util/security/encryptionInTransit')

describe('util/requestDispatcher', function () {
  let dispatcher
  let mockInstanceManager

  function createDispatcher (overrides = {}) {
    const mockStorage = {
      _isLocalStorageSupported: jest.fn().mockReturnValue(true),
      read: jest.fn().mockReturnValue(false),
      save: jest.fn().mockReturnValue(true),
      remove: jest.fn().mockReturnValue(true),
      readFromLSorCookie: jest.fn().mockReturnValue(null),
      saveToLSorCookie: jest.fn(),
      isUnsavedEvent: jest.fn().mockReturnValue(false),
      getMetaProp: jest.fn().mockReturnValue(false),
      removeBackup: jest.fn()
    }

    mockInstanceManager = {
      isDefault: true,
      state: {
        blockRequest: false,
        isOptInRequest: false,
        globalCache: { REQ_N: 0, RESP_N: 0, gcookie: null }
      },
      isOULInProgress: false,
      oulReqN: 0,
      enableFetchApi: false,
      enableEncryptionInTransit: false,
      storage: mockStorage,
      ...overrides
    }

    const mockLogger = { debug: jest.fn(), error: jest.fn() }
    const mockDevice = { gcookie: null }
    const mockAccount = { id: 'test-account' }

    dispatcher = new RequestDispatcher({
      logger: mockLogger,
      device: mockDevice,
      account: mockAccount,
      instanceManager: mockInstanceManager
    })

    return dispatcher
  }

  describe('fire request', () => {
    beforeEach(() => {
      jest.clearAllMocks()

      createDispatcher()

      // Mock the handleFetchResponse method to avoid actual fetch calls
      dispatcher.handleFetchResponse = jest.fn().mockResolvedValue()

      // Mock DOM methods
      document.getElementsByClassName = jest.fn().mockReturnValue([])
      document.createElement = jest.fn().mockReturnValue({
        setAttribute: jest.fn(),
        async: true
      })
      document.getElementsByTagName = jest.fn().mockReturnValue([{
        appendChild: jest.fn()
      }])

      // Mock window properties
      window.clevertap = undefined
      window.wizrocket = undefined

      addToURL.mockImplementation((url, key, value) => `${url}&${key}=${value}`)
      compressData.mockImplementation(data => data)
    })

    describe('drop request due to opt out', () => {
      test('should drop request and log in debug if optout cookie (endsWith:00) is set', () => {
        dispatcher.device = {
          gcookie: '123' + OPTOUT_COOKIE_ENDSWITH
        }

        dispatcher.fireRequest('some', true, true)
        expect(dispatcher.logger.debug).toHaveBeenCalledWith(expect.stringContaining('123:OO'))
      })

      test('should NOT drop an opt-in replay even when opt-out cookie is set', () => {
        dispatcher.device = {
          gcookie: '123' + OPTOUT_COOKIE_ENDSWITH
        }
        
        dispatcher.sendWithLock('optin-request', true, false, 'evt', { eventKey: 'eid-123', rn: 1, isOptIn: true, optInUser: '123' })

        const debugCalls = dispatcher.logger.debug.mock.calls.map(c => c[0])
        const wasDropped = debugCalls.some(msg => typeof msg === 'string' && msg.includes('req dropped due to optout'))
        expect(wasDropped).toBe(false)
      })

      const wasDropped = () => dispatcher.logger.debug.mock.calls.some(([msg]) => typeof msg === 'string' && msg.includes('req dropped due to optout'))

      test('should keep an opt-in for its user once the opt-out suffix is gone', () => {
        dispatcher.device = { gcookie: 'guid-A' }

        dispatcher.sendWithLock('optin-request', true, false, 'evt', { eventKey: 'eid-123', rn: 1, isOptIn: true, optInUser: 'guid-A' })

        expect(wasDropped()).toBe(false)
      })

      test('should drop an opt-in sent under another opted-out user', () => {
        dispatcher.device = { gcookie: 'guid-B' + OPTOUT_COOKIE_ENDSWITH }

        dispatcher.sendWithLock('optin-request', true, false, 'evt', { eventKey: 'eid-123', rn: 1, isOptIn: true, optInUser: 'guid-A' })

        expect(wasDropped()).toBe(true)
      })

      describe('opt-out requests under an opted-out user', () => {
        const { getURLParam: realGetURLParam } = jest.requireActual('../../../src/util/url')

        beforeEach(() => {
          getURLParam.mockImplementation(realGetURLParam)
          dispatcher.device = { gcookie: 'guid-A' + OPTOUT_COOKIE_ENDSWITH }
        })

        afterEach(() => getURLParam.mockReset())

        test.each([['live', { isLiveSend: true }], ['replayed', { isReplay: true }]])('should send a %s opt-out', (_, opts) => {
          dispatcher.sendWithLock('http://x.com?t=96&optOut=true&rn=1', false, false, undefined, { eventKey: 'eid-out', rn: 1, ownReqN: 1, unbacked: true, ...opts })

          expect(wasDropped()).toBe(false)
          expect(mockInstanceManager.storage.removeBackup).not.toHaveBeenCalled()
          expect(addToURL).toHaveBeenCalledWith(expect.any(String), 'gc', 'guid-A' + OPTOUT_COOKIE_ENDSWITH)
        })

        test.each([['an event', ''], ['an opt-in with no owner', '&optOut=false']])('should still drop %s', (_, param) => {
          dispatcher.sendWithLock('http://x.com?t=96' + param + '&rn=1', false, false, undefined, { eventKey: 'eid-ev', rn: 1, ownReqN: 1, isLiveSend: true })

          expect(wasDropped()).toBe(true)
        })
      })

      test('should drop an opt-in with no recorded owner under an opted-out user', () => {
        dispatcher.device = { gcookie: 'guid-A' + OPTOUT_COOKIE_ENDSWITH }

        dispatcher.sendWithLock('optin-request', true, false, 'evt', { eventKey: 'eid-123', rn: 1, isOptIn: true })

        expect(wasDropped()).toBe(true)
      })
    })

    describe('sendWithLock backup re-check', () => {
      beforeEach(() => {
        Object.defineProperty(global.navigator, 'locks', {
          value: { request: jest.fn((name, opts, onGrant) => onGrant({ name })) },
          configurable: true
        })
        dispatcher.device = { gcookie: 'abc' }
        mockInstanceManager.storage.readFromLSorCookie.mockReturnValue(null)
      })

      afterEach(() => {
        delete global.navigator.locks
      })

      test('should send a live send even when its backup entry is missing', () => {
        dispatcher.sendWithLock('live', false, false, 'evt', { eventKey: 'eid-1', rn: 5, isLiveSend: true })

        expect(mockInstanceManager.storage.readFromLSorCookie).not.toHaveBeenCalledWith(LCOOKIE_NAME, true)
        expect(mockInstanceManager.storage.readFromLSorCookie).toHaveBeenCalledWith(MUTE_EXPIRY_KEY)
      })

      test('should skip a replay whose backup entry is gone', () => {
        dispatcher.sendWithLock('replay', false, false, 'evt', { eventKey: 'eid-2', rn: 5 })

        expect(dispatcher.logger.debug).toHaveBeenCalledWith('Backup entry gone after lock acquire, skipping: 5')
        expect(mockInstanceManager.storage.readFromLSorCookie).not.toHaveBeenCalledWith(MUTE_EXPIRY_KEY)
      })

      test('should re-check storage, not a cached map this tab could not save', () => {
        // The cached map still holds the entry; storage shows another tab has acknowledged it
        mockInstanceManager.storage.readFromLSorCookie.mockImplementation((key, skipCache, storageOnly) =>
          key === LCOOKIE_NAME ? (storageOnly ? {} : { 5: { q: 'replay', eid: 'eid-2' } }) : null)

        dispatcher.sendWithLock('replay', false, false, 'evt', { eventKey: 'eid-2', rn: 5 })

        expect(dispatcher.logger.debug).toHaveBeenCalledWith('Backup entry gone after lock acquire, skipping: 5')
        expect(mockInstanceManager.storage.readFromLSorCookie).not.toHaveBeenCalledWith(MUTE_EXPIRY_KEY)
      })

      test('should re-check an event this tab could not save against its own map', () => {
        // Never reached storage, but still waiting in this tab's map
        mockInstanceManager.storage.isUnsavedEvent.mockImplementation((key) => key === 'eid-2')
        mockInstanceManager.storage.readFromLSorCookie.mockImplementation((key, skipCache, storageOnly) =>
          key === LCOOKIE_NAME ? (storageOnly ? {} : { 5: { q: 'replay', eid: 'eid-2' } }) : null)

        dispatcher.sendWithLock('replay', false, false, 'evt', { eventKey: 'eid-2', rn: 5 })

        expect(mockInstanceManager.storage.readFromLSorCookie).toHaveBeenCalledWith(MUTE_EXPIRY_KEY)
      })

      test('should skip an event this tab could not save once its own send was acknowledged', () => {
        mockInstanceManager.storage.isUnsavedEvent.mockImplementation((key) => key === 'eid-2')
        mockInstanceManager.storage.readFromLSorCookie.mockImplementation((key) => key === LCOOKIE_NAME ? {} : null)

        dispatcher.sendWithLock('replay', false, false, 'evt', { eventKey: 'eid-2', rn: 5 })

        expect(dispatcher.logger.debug).toHaveBeenCalledWith('Backup entry gone after lock acquire, skipping: 5')
        expect(mockInstanceManager.storage.readFromLSorCookie).not.toHaveBeenCalledWith(MUTE_EXPIRY_KEY)
      })

      describe('skipped with no gcookie yet', () => {
        beforeEach(() => {
          mockInstanceManager.state.blockRequest = true
        })

        test('should take the gcookie the other tab\'s response saved and unblock', () => {
          dispatcher.device = { gcookie: null, refreshGuid: jest.fn(function () { this.gcookie = 'guid-saved'; return this.gcookie }) }

          dispatcher.sendWithLock('first', false, false, 'evt', { eventKey: 'eid-f', rn: 5 })

          expect(dispatcher.device.refreshGuid).toHaveBeenCalled()
          expect(dispatcher.device.gcookie).toBe('guid-saved')
          expect(mockInstanceManager.state.blockRequest).toBe(false)
        })

        test('should release a skipped login, take the gcookie its response saved and unblock', () => {
          dispatcher.device = { gcookie: null, refreshGuid: jest.fn(function () { this.gcookie = 'guid-login'; return this.gcookie }) }
          mockInstanceManager.isOULInProgress = true
          mockInstanceManager.oulEventKey = 'eid-login'

          dispatcher.sendWithLock('login', false, true, undefined, { eventKey: 'eid-login', rn: 5 })

          expect(mockInstanceManager.isOULInProgress).toBe(false)
          expect(dispatcher.device.gcookie).toBe('guid-login')
          expect(mockInstanceManager.state.blockRequest).toBe(false)
        })

        test('should unblock without a gcookie when the skipped send is the one that set blockRequest', () => {
          dispatcher.device = { gcookie: null, refreshGuid: jest.fn().mockReturnValue(null) }
          mockInstanceManager.state.blockRequest = false
          // The first request closes the gate; its retry then finds the entry gone
          dispatcher.sendWithLock('first', false, false, 'evt', { eventKey: 'eid-f', rn: 1, ownReqN: 1, isLiveSend: true })
          expect(mockInstanceManager.state.blockRequest).toBe(true)

          dispatcher.sendWithLock('first', false, false, 'evt', { eventKey: 'eid-f', rn: 1, ownReqN: 1 })

          expect(mockInstanceManager.state.blockRequest).toBe(false)
        })

        test('should not reopen the gate for an owner whose gcookie has since arrived', () => {
          dispatcher.device = { gcookie: null, refreshGuid: jest.fn().mockReturnValue(null) }
          mockInstanceManager.state.blockRequest = false
          dispatcher.sendWithLock('first', false, false, 'evt', { eventKey: 'eid-f', rn: 1, ownReqN: 1, isLiveSend: true })
          // The response sets the gcookie; a later send sees it
          dispatcher.device.gcookie = 'guid-A'
          dispatcher.sendWithLock('next', false, false, 'evt', { eventKey: 'eid-n', rn: 2, ownReqN: 2, isLiveSend: true })
          // The gate closes again without a send (clear / user switch)
          dispatcher.device.gcookie = null
          mockInstanceManager.state.blockRequest = true

          dispatcher.sendWithLock('first', false, false, 'evt', { eventKey: 'eid-f', rn: 1, ownReqN: 1 })

          expect(mockInstanceManager.state.blockRequest).toBe(true)
        })

        test('should stay blocked without a gcookie when another request set blockRequest', () => {
          dispatcher.device = { gcookie: null, refreshGuid: jest.fn().mockReturnValue(null) }
          mockInstanceManager.state.blockRequest = false
          dispatcher.sendWithLock('first', false, false, 'evt', { eventKey: 'eid-f', rn: 1, ownReqN: 1, isLiveSend: true })

          dispatcher.sendWithLock('replay', false, false, undefined, { eventKey: 'eid-r', rn: 5, isReplay: true })

          expect(mockInstanceManager.state.blockRequest).toBe(true)
        })

        test('should stay blocked while a login of this tab is still in flight', () => {
          dispatcher.device = { gcookie: null, refreshGuid: jest.fn() }
          mockInstanceManager.isOULInProgress = true
          mockInstanceManager.oulEventKey = 'eid-login'

          dispatcher.sendWithLock('other', false, false, 'evt', { eventKey: 'eid-f', rn: 5 })

          expect(dispatcher.device.refreshGuid).not.toHaveBeenCalled()
          expect(mockInstanceManager.state.blockRequest).toBe(true)
          mockInstanceManager.isOULInProgress = false
        })
      })

      test('should send a retry of an unbacked event even though it has no backup entry', () => {
        dispatcher.sendWithLock('retry', false, false, 'evt', { eventKey: 'eid-4', rn: 5, isLiveSend: false, unbacked: true, retryAttempt: 1 })

        expect(mockInstanceManager.storage.readFromLSorCookie).not.toHaveBeenCalledWith(LCOOKIE_NAME, true)
        expect(mockInstanceManager.storage.readFromLSorCookie).toHaveBeenCalledWith(MUTE_EXPIRY_KEY)
      })

      test('should wait for a busy lock and stop once the holder has delivered the event', async () => {
        navigator.locks.request.mockImplementationOnce((name, opts, onGrant) => onGrant(null))

        dispatcher.sendWithLock('replay', false, false, 'evt', { eventKey: 'eid-5', rn: 5 })
        jest.advanceTimersByTime(LOCK_HANDOVER_DELAY_MS)
        await flushPromises()

        expect(navigator.locks.request).toHaveBeenCalledTimes(2)
        expect(dispatcher.logger.debug).toHaveBeenCalledWith('Backup entry gone after lock acquire, skipping: 5')
        expect(mockInstanceManager.storage.readFromLSorCookie).not.toHaveBeenCalledWith(MUTE_EXPIRY_KEY)
      })

      test('should wait for a busy lock and take over when the holder dies before acking', async () => {
        mockInstanceManager.storage.readFromLSorCookie.mockImplementation((key) => key === LCOOKIE_NAME ? { 5: { q: 'replay' } } : null)
        let grantWhenFree
        navigator.locks.request
          .mockImplementationOnce((name, opts, onGrant) => onGrant(null))
          .mockImplementationOnce((name, opts, onGrant) => new Promise((resolve) => { grantWhenFree = () => resolve(onGrant({ name })) }))

        dispatcher.sendWithLock('replay', false, false, 'evt', { eventKey: 'eid-6', rn: 5 })

        expect(navigator.locks.request.mock.calls.map(([, opts]) => opts.ifAvailable)).toEqual([true, false])
        // Nothing is sent, and no timer is running, while the other tab holds the lock
        expect(mockInstanceManager.storage.readFromLSorCookie).not.toHaveBeenCalledWith(MUTE_EXPIRY_KEY)
        expect(jest.getTimerCount()).toBe(0)

        grantWhenFree()
        await flushPromises()
        // The backup is not checked until the other tab's changes have had time to arrive
        expect(mockInstanceManager.storage.readFromLSorCookie).not.toHaveBeenCalled()

        jest.advanceTimersByTime(LOCK_HANDOVER_DELAY_MS)
        await flushPromises()

        expect(navigator.locks.request).toHaveBeenCalledTimes(2)
        expect(mockInstanceManager.storage.readFromLSorCookie).toHaveBeenCalledWith(MUTE_EXPIRY_KEY)
      })
    })

    describe('sendWithLock with a lock granted later', () => {
      let grants

      beforeEach(() => {
        grants = []
        Object.defineProperty(global.navigator, 'locks', {
          value: { request: jest.fn((name, opts, onGrant) => new Promise((resolve) => grants.push((lock = { name }) => resolve(onGrant(lock))))) },
          configurable: true
        })
        dispatcher.device = { gcookie: null }
        mockInstanceManager.storage.readFromLSorCookie.mockReturnValue(null)
      })

      afterEach(() => {
        delete global.navigator.locks
      })

      test('should leave a replay in the backup when the app goes offline before the lock is granted', async () => {
        dispatcher.device = { gcookie: 'abc' }
        mockInstanceManager.storage.readFromLSorCookie.mockImplementation((key) =>
          key === LCOOKIE_NAME ? { 5: { q: 'replay', eid: 'eid-r' } } : null)
        dispatcher.sendWithLock('replay', false, false, undefined, { eventKey: 'eid-r', rn: 5, isReplay: true })
        mockInstanceManager.state.offline = true

        await grants[0]()

        expect(mockInstanceManager.storage.readFromLSorCookie).not.toHaveBeenCalledWith(MUTE_EXPIRY_KEY)
        expect(mockInstanceManager.storage.removeBackup).not.toHaveBeenCalled()
        mockInstanceManager.state.offline = false
      })

      test('should hold a replay under the rn of a live send that has not been sent yet', async () => {
        dispatcher.device = { gcookie: 'abc' }
        // This tab's live event A at rn 5 is still waiting for its lock
        dispatcher.sendWithLock('live', false, false, 'evt', { eventKey: 'eid-A', rn: 5, ownReqN: 5, isLiveSend: true })
        // Another tab has since put its event B in slot 5
        mockInstanceManager.storage.readFromLSorCookie.mockImplementation((key) =>
          key === LCOOKIE_NAME ? { 5: { q: 'replay', eid: 'eid-B' } } : null)
        dispatcher.sendWithLock('replay', false, false, undefined, { eventKey: 'eid-B', rn: 5, isReplay: true })

        await grants[1]()

        expect(mockInstanceManager.storage.readFromLSorCookie).not.toHaveBeenCalledWith(MUTE_EXPIRY_KEY)
        expect(dispatcher.takeSentEventKey(5)).toBe('eid-A')
      })

      test('should free the rn when this tab\'s send is skipped, so a later replay can use it', async () => {
        dispatcher.device = { gcookie: 'abc' }
        dispatcher.sendWithLock('live', false, false, 'evt', { eventKey: 'eid-A', rn: 5, ownReqN: 5, isLiveSend: true })
        // A's retry finds its entry gone (another tab acknowledged it)
        mockInstanceManager.storage.readFromLSorCookie.mockImplementation((key) => key === LCOOKIE_NAME ? {} : null)
        dispatcher.sendWithLock('live', false, false, 'evt', { eventKey: 'eid-A', rn: 5, ownReqN: 5 })

        await grants[1]()

        expect(dispatcher.takeSentEventKey(5)).toBeUndefined()
      })

      test('should still send a replay when the app stays online', async () => {
        dispatcher.device = { gcookie: 'abc' }
        mockInstanceManager.storage.readFromLSorCookie.mockImplementation((key) =>
          key === LCOOKIE_NAME ? { 5: { q: 'replay', eid: 'eid-r' } } : null)
        dispatcher.sendWithLock('replay', false, false, undefined, { eventKey: 'eid-r', rn: 5, isReplay: true })

        await grants[0]()

        expect(mockInstanceManager.storage.readFromLSorCookie).toHaveBeenCalledWith(MUTE_EXPIRY_KEY)
      })

      test('should set blockRequest before the lock is granted when there is no gcookie', () => {
        dispatcher.sendWithLock('first', false, false, 'evt', { eventKey: 'eid-1', rn: 1, ownReqN: 1, isLiveSend: true })

        expect(grants).toHaveLength(1)
        expect(mockInstanceManager.state.blockRequest).toBe(true)
      })

      test('should set isOULInProgress before the lock is granted for a login request', () => {
        dispatcher.device = { gcookie: 'abc' }

        dispatcher.sendWithLock('oul', false, true, 'evt', { eventKey: 'eid-2', rn: 1, ownReqN: 1, isLiveSend: true })

        expect(grants).toHaveLength(1)
        expect(mockInstanceManager.isOULInProgress).toBe(true)
        expect(mockInstanceManager.state.blockRequest).toBe(false)
      })

      test('should clear blockRequest when the SDK is muted before the lock is granted', async () => {
        dispatcher.sendWithLock('first', false, false, 'evt', { eventKey: 'eid-1', rn: 1, ownReqN: 1, isLiveSend: true })
        expect(mockInstanceManager.state.blockRequest).toBe(true)

        // A response sets the mute before the lock callback runs
        mockInstanceManager.storage.readFromLSorCookie.mockImplementation((key) => key === MUTE_EXPIRY_KEY ? Date.now() + 60000 : null)
        grants[0]()
        await flushPromises()

        expect(mockInstanceManager.storage.removeBackup).toHaveBeenCalledWith(expect.anything(), dispatcher.logger, 'eid-1')
        expect(mockInstanceManager.state.blockRequest).toBe(false)
      })

      test('should clear blockRequest when a muted replay drops another tab\'s first request', async () => {
        dispatcher.device = { gcookie: 'abc' }
        mockInstanceManager.state.blockRequest = true // set by the tab that created the request
        mockInstanceManager.storage.readFromLSorCookie.mockImplementation((key) => {
          if (key === MUTE_EXPIRY_KEY) return Date.now() + 60000
          return key === LCOOKIE_NAME ? { 1: { q: 'first', eid: 'eid-1' } } : null
        })

        dispatcher.sendWithLock('first', false, false, undefined, { eventKey: 'eid-1', rn: 1 })
        grants[0]()
        await flushPromises()

        expect(mockInstanceManager.state.blockRequest).toBe(false)
      })

      test('should not set the flags early for a replay', () => {
        dispatcher.sendWithLock('replay', false, true, 'evt', { eventKey: 'eid-3', rn: 1 })

        expect(mockInstanceManager.state.blockRequest).toBe(false)
        expect(mockInstanceManager.isOULInProgress).toBe(false)
      })

      test('should drop an opted-out user\'s request right away, without the lock or the flags', () => {
        dispatcher.device = { gcookie: '123' + OPTOUT_COOKIE_ENDSWITH }

        dispatcher.sendWithLock('oul', false, true, 'evt', { eventKey: 'eid-5', rn: 1, isLiveSend: true })

        expect(navigator.locks.request).not.toHaveBeenCalled()
        expect(mockInstanceManager.storage.removeBackup).toHaveBeenCalledWith(1, dispatcher.logger, 'eid-5')
        expect(mockInstanceManager.isOULInProgress).toBe(false)
      })

      test('should send an opt-in as the user who made it when the app switches to another opted-out user before the lock', async () => {
        dispatcher.device = { gcookie: 'guid-A' + OPTOUT_COOKIE_ENDSWITH }

        dispatcher.sendWithLock('optin', false, false, undefined, { eventKey: 'eid-o', rn: 1, ownReqN: 1, isOptIn: true, optInUser: 'guid-A', isLiveSend: true })
        dispatcher.device.gcookie = 'guid-B' + OPTOUT_COOKIE_ENDSWITH // onUserLogin to a cached, opted-out user
        grants.forEach((grant) => grant())
        await flushPromises()

        expect(addToURL).toHaveBeenCalledWith(expect.any(String), 'gc', 'guid-A' + OPTOUT_COOKIE_ENDSWITH)
        expect(addToURL).not.toHaveBeenCalledWith(expect.any(String), 'gc', 'guid-B' + OPTOUT_COOKIE_ENDSWITH)
        expect(mockInstanceManager.storage.removeBackup).not.toHaveBeenCalled()
      })

      test('should send a live event as the user it was created under after a switch to a cached user', async () => {
        dispatcher.device = { gcookie: 'guid-A' }

        dispatcher.sendWithLock('evt', false, false, 'evt', { eventKey: 'eid-a', rn: 1, ownReqN: 1, isLiveSend: true })
        dispatcher.device.gcookie = 'guid-B' // onUserLogin to a cached user, same tick
        grants.forEach((grant) => grant())
        await flushPromises()

        expect(addToURL).toHaveBeenCalledWith(expect.any(String), 'gc', 'guid-A')
        expect(addToURL).not.toHaveBeenCalledWith(expect.any(String), 'gc', 'guid-B')
      })

      test('should send a live event as the user it was created under after a switch to a new user', async () => {
        dispatcher.device = { gcookie: 'guid-A' }
        mockInstanceManager.state.globalCache = { REQ_N: 2, RESP_N: 0 }

        dispatcher.sendWithLock('evt', false, false, 'evt', { eventKey: 'eid-a', rn: 1, ownReqN: 1, isLiveSend: true })
        dispatcher.device.gcookie = null // onUserLogin for a new user clears the identity
        grants.forEach((grant) => grant())
        await flushPromises()

        // Sent now with A's gcookie, not held waiting for the new user's
        expect(addToURL).toHaveBeenCalledWith(expect.any(String), 'gc', 'guid-A')
        expect(addToURL).toHaveBeenCalledWith(expect.any(String), 'tries', expect.anything())
      })

      test('should send a live event with the ARP it was created under after a user switch, without d_e', async () => {
        dispatcher.device = { gcookie: 'guid-A' }
        let arp = { user: 'A', d_e: 'x' }
        mockInstanceManager.storage._isLocalStorageSupported = jest.fn().mockReturnValue(true)
        mockInstanceManager.storage.readFromLSorCookie.mockImplementation((key) => key === ARP_COOKIE ? arp : null)

        dispatcher.sendWithLock('evt', false, false, 'evt', { eventKey: 'eid-a', rn: 1, ownReqN: 1, isLiveSend: true })
        dispatcher.device.gcookie = 'guid-B'
        arp = { user: 'B' }
        grants.forEach((grant) => grant())
        await flushPromises()

        expect(compressData).toHaveBeenCalledWith(JSON.stringify({ user: 'A' }), expect.anything())
        expect(compressData).not.toHaveBeenCalledWith(JSON.stringify({ user: 'B' }), expect.anything())
      })

      test('should send the current ARP when the user has not changed', async () => {
        dispatcher.device = { gcookie: 'guid-A' }
        let arp = { v: 1 }
        mockInstanceManager.storage._isLocalStorageSupported = jest.fn().mockReturnValue(true)
        mockInstanceManager.storage.readFromLSorCookie.mockImplementation((key) => key === ARP_COOKIE ? arp : null)

        dispatcher.sendWithLock('evt', false, false, 'evt', { eventKey: 'eid-a', rn: 1, ownReqN: 1, isLiveSend: true })
        arp = { v: 2 } // another response updated ARP before the lock was granted
        grants.forEach((grant) => grant())
        await flushPromises()

        expect(compressData).toHaveBeenCalledWith(JSON.stringify({ v: 2 }), expect.anything())
        expect(compressData).not.toHaveBeenCalledWith(JSON.stringify({ v: 1 }), expect.anything())
      })

      test('should drop a live event when the same user opts out before the lock', async () => {
        dispatcher.device = { gcookie: 'guid-A' }

        dispatcher.sendWithLock('evt', false, false, 'evt', { eventKey: 'eid-a', rn: 1, ownReqN: 1, isLiveSend: true })
        dispatcher.device.gcookie = 'guid-A' + OPTOUT_COOKIE_ENDSWITH // opt-out response for the same user
        grants.forEach((grant) => grant())
        await flushPromises()

        expect(addToURL).not.toHaveBeenCalledWith(expect.any(String), 'tries', expect.anything())
        expect(mockInstanceManager.storage.removeBackup).toHaveBeenCalledWith(expect.anything(), dispatcher.logger, 'eid-a')
      })

      test('should wait for the first gcookie when a live send was created without one', async () => {
        mockInstanceManager.state.globalCache = { REQ_N: 2, RESP_N: 0 }

        dispatcher.sendWithLock('second', false, false, 'evt', { eventKey: 'eid-2', rn: 2, ownReqN: 2, isLiveSend: true })
        grants.forEach((grant) => grant())
        await flushPromises()

        expect(addToURL).not.toHaveBeenCalledWith(expect.any(String), 'tries', expect.anything())
        jest.clearAllTimers() // the scheduled wait would otherwise fire in later tests
      })

      test('should send a replay as the user it was dispatched under after a switch to a cached user', async () => {
        dispatcher.device = { gcookie: 'guid-A' }
        mockInstanceManager.storage.readFromLSorCookie.mockImplementation((key) => key === LCOOKIE_NAME ? { 1: { q: 'evt', eid: 'eid-r' } } : null)

        dispatcher.sendWithLock('evt', false, false, undefined, { eventKey: 'eid-r', rn: 1, isReplay: true })
        dispatcher.device.gcookie = 'guid-B'
        grants.forEach((grant) => grant())
        await flushPromises()

        expect(addToURL).toHaveBeenCalledWith(expect.any(String), 'gc', 'guid-A')
        expect(addToURL).not.toHaveBeenCalledWith(expect.any(String), 'gc', 'guid-B')
      })

      test('should drop a replay dispatched under an opted-out user after a switch to an opted-in user', async () => {
        dispatcher.device = { gcookie: 'guid-A' + OPTOUT_COOKIE_ENDSWITH }
        mockInstanceManager.storage.readFromLSorCookie.mockImplementation((key) => key === LCOOKIE_NAME ? { 1: { q: 'evt', eid: 'eid-r' } } : null)

        dispatcher.sendWithLock('evt', false, false, undefined, { eventKey: 'eid-r', rn: 1, isReplay: true })
        dispatcher.device.gcookie = 'guid-B' // onUserLogin to a cached, opted-in user
        grants.forEach((grant) => grant())
        await flushPromises()

        expect(addToURL).not.toHaveBeenCalledWith(expect.any(String), 'tries', expect.anything())
        expect(mockInstanceManager.storage.removeBackup).toHaveBeenCalledWith(expect.anything(), dispatcher.logger, 'eid-r')
      })

      test('should drop a replay when the same user opts out before the lock', async () => {
        dispatcher.device = { gcookie: 'guid-A' }
        mockInstanceManager.storage.readFromLSorCookie.mockImplementation((key) => key === LCOOKIE_NAME ? { 1: { q: 'evt', eid: 'eid-r' } } : null)

        dispatcher.sendWithLock('evt', false, false, undefined, { eventKey: 'eid-r', rn: 1, isReplay: true })
        dispatcher.device.gcookie = 'guid-A' + OPTOUT_COOKIE_ENDSWITH // same user opts out
        grants.forEach((grant) => grant())
        await flushPromises()

        expect(addToURL).not.toHaveBeenCalledWith(expect.any(String), 'tries', expect.anything())
      })
    })

    describe('sendWithLock when the lock request fails', () => {
      afterEach(() => {
        delete global.navigator.locks
      })

      const useLocks = (request) => Object.defineProperty(global.navigator, 'locks', {
        value: { request: jest.fn(request) },
        configurable: true
      })

      beforeEach(() => {
        dispatcher.device = { gcookie: 'abc' }
        mockInstanceManager.storage.readFromLSorCookie.mockReturnValue(null)
      })

      test('should send without a lock when the lock request rejects', async () => {
        useLocks(() => Promise.reject(new DOMException('opaque origin', 'SecurityError')))

        dispatcher.sendWithLock('evt', false, false, 'evt', { eventKey: 'eid-1', rn: 1, isLiveSend: true })
        await flushPromises()

        expect(dispatcher.logger.debug).toHaveBeenCalledWith('Lock request failed, sending without lock: eid-1', expect.any(DOMException))
        expect(addToURL).toHaveBeenCalledWith(expect.any(String), 'tries', 1)
      })

      test('should log and not resend when sending under a granted lock throws', async () => {
        useLocks((name, opts, onGrant) => onGrant({ name }))
        addToURL.mockImplementationOnce(() => { throw new Error('boom') })

        dispatcher.sendWithLock('evt', false, false, 'evt', { eventKey: 'eid-3', rn: 1, isLiveSend: true })
        await flushPromises()

        expect(dispatcher.logger.error).toHaveBeenCalledWith('Error while sending locked request: eid-3', expect.any(Error))
        expect(navigator.locks.request).toHaveBeenCalledTimes(1)
        expect(dispatcher.logger.debug).not.toHaveBeenCalledWith(expect.stringContaining('sending without lock'), expect.anything())
      })
    })

    describe('sendWithLock when another tab reused the rn', () => {
      beforeEach(() => {
        Object.defineProperty(global.navigator, 'locks', {
          value: { request: jest.fn((name, opts, onGrant) => onGrant({ name })) },
          configurable: true
        })
        dispatcher.device = { gcookie: 'abc' }
      })

      afterEach(() => {
        delete global.navigator.locks
      })

      const backupWith = (entry) => mockInstanceManager.storage.readFromLSorCookie.mockImplementation((key) => key === LCOOKIE_NAME ? { 5: entry } : null)

      test('should skip a replay when its rn now holds a different event', () => {
        backupWith({ q: 'other', eid: 'eid-other' })

        dispatcher.sendWithLock('replay', false, false, 'evt', { eventKey: 'eid-mine', rn: 5 })

        expect(dispatcher.logger.debug).toHaveBeenCalledWith('Backup entry 5 now holds another event, skipping: eid-mine')
        expect(mockInstanceManager.storage.readFromLSorCookie).not.toHaveBeenCalledWith(MUTE_EXPIRY_KEY)
      })

      test('should send a replay when its rn still holds the same event', () => {
        backupWith({ q: 'replay', eid: 'eid-mine' })

        dispatcher.sendWithLock('replay', false, false, 'evt', { eventKey: 'eid-mine', rn: 5 })

        expect(mockInstanceManager.storage.readFromLSorCookie).toHaveBeenCalledWith(MUTE_EXPIRY_KEY)
      })

      test('should send a replay of an entry from an older SDK that has no eid', () => {
        backupWith({ q: 'replay&i=123' })
        getURLParam.mockImplementation((url, key) => key === 'i' && url === 'replay&i=123' ? '123' : '')

        dispatcher.sendWithLock('replay', false, false, 'evt', { eventKey: 'legacy-5-123', rn: 5 })

        expect(mockInstanceManager.storage.readFromLSorCookie).toHaveBeenCalledWith(MUTE_EXPIRY_KEY)
      })

      test('should skip a legacy replay when an older SDK put another event in its rn', () => {
        backupWith({ q: 'other&i=456' })
        getURLParam.mockImplementation((url, key) => key === 'i' && url === 'other&i=456' ? '456' : '')

        dispatcher.sendWithLock('replay', false, false, 'evt', { eventKey: 'legacy-5-123', rn: 5 })

        expect(dispatcher.logger.debug).toHaveBeenCalledWith('Backup entry 5 now holds another event, skipping: legacy-5-123')
        expect(mockInstanceManager.storage.readFromLSorCookie).not.toHaveBeenCalledWith(MUTE_EXPIRY_KEY)
      })

      test('should remember which event it sent under an rn so the response removes only that one', () => {
        backupWith({ q: 'replay', eid: 'eid-mine' })
        getURLParam.mockImplementation((url, key) => key === 'rn' ? '5' : '')

        dispatcher.sendWithLock('replay', false, false, 'evt', { eventKey: 'eid-mine', rn: 5 })

        expect(dispatcher.takeSentEventKey(5)).toBe('eid-mine')
        expect(dispatcher.takeSentEventKey(5)).toBeUndefined()
      })

      test('should leave a replay in the backup while another event of this tab is in flight under its rn', () => {
        getURLParam.mockImplementation((url, key) => key === 'rn' ? '5' : '')
        // This tab's own event A is in flight under rn 5
        dispatcher.sendWithLock('live', false, false, 'evt', { eventKey: 'eid-A', rn: 5, isLiveSend: true })
        // Another tab has since put its event B in slot 5
        backupWith({ q: 'replay', eid: 'eid-B' })

        dispatcher.sendWithLock('replay', false, false, undefined, { eventKey: 'eid-B', rn: 5, isReplay: true })

        // A's response still removes only A
        expect(dispatcher.takeSentEventKey(5)).toBe('eid-A')
      })

      test('should replay an entry once nothing else is in flight under its rn', () => {
        getURLParam.mockImplementation((url, key) => key === 'rn' ? '5' : '')
        dispatcher.sendWithLock('live', false, false, 'evt', { eventKey: 'eid-A', rn: 5, isLiveSend: true })
        dispatcher.takeSentEventKey(5) // A's response arrives
        backupWith({ q: 'replay', eid: 'eid-B' })

        dispatcher.sendWithLock('replay', false, false, undefined, { eventKey: 'eid-B', rn: 5, isReplay: true })

        expect(dispatcher.takeSentEventKey(5)).toBe('eid-B')
      })
    })

    describe('sendWithLock releases a login this tab will never get a response for', () => {
      beforeEach(() => {
        Object.defineProperty(global.navigator, 'locks', {
          value: { request: jest.fn((name, opts, onGrant) => onGrant({ name })) },
          configurable: true
        })
        dispatcher.device = { gcookie: 'abc', refreshGuid: jest.fn() }
        mockInstanceManager.isOULInProgress = true
        mockInstanceManager.oulReqN = 5
        mockInstanceManager.oulEventKey = 'eid-login'
        getURLParam.mockImplementation((url, key) => key === 'rn' ? '5' : '')
      })

      afterEach(() => {
        delete global.navigator.locks
      })

      const backupWith = (map) => mockInstanceManager.storage.readFromLSorCookie.mockImplementation((key) => key === LCOOKIE_NAME ? map : null)

      test('should release, keeping this tab\'s identity, when the login entry is gone', () => {
        backupWith({})

        dispatcher.sendWithLock('login', false, true, undefined, { eventKey: 'eid-login', rn: 5 })

        expect(mockInstanceManager.isOULInProgress).toBe(false)
        expect(dispatcher.device.refreshGuid).not.toHaveBeenCalled()
        expect(dispatcher.device.gcookie).toBe('abc')
      })

      test('should release when the login entry now holds another event', () => {
        backupWith({ 5: { q: 'other', eid: 'eid-other' } })

        dispatcher.sendWithLock('login', false, true, undefined, { eventKey: 'eid-login', rn: 5 })

        expect(mockInstanceManager.isOULInProgress).toBe(false)
      })

      test('should release when the login is dropped as muted', () => {
        mockInstanceManager.storage.readFromLSorCookie.mockImplementation((key) => {
          if (key === MUTE_EXPIRY_KEY) return Date.now() + 60000
          return key === LCOOKIE_NAME ? { 5: { q: 'login', eid: 'eid-login' } } : null
        })

        dispatcher.sendWithLock('login', false, true, undefined, { eventKey: 'eid-login', rn: 5 })

        expect(mockInstanceManager.isOULInProgress).toBe(false)
      })

      test('should keep waiting when a stale attempt for another login skips under the same rn', () => {
        // Another tab's old login at rn 5 was acknowledged, and this tab reused 5 for its own login
        backupWith({ 5: { q: 'login', eid: 'eid-login' } })

        dispatcher.sendWithLock('stale-login', false, true, undefined, { eventKey: 'eid-stale', rn: 5 })

        expect(mockInstanceManager.isOULInProgress).toBe(true)
      })

      test('should register a replayed login as the owner when it opens the gate', () => {
        mockInstanceManager.isOULInProgress = false
        backupWith({ 7: { q: 'login', eid: 'eid-replayed', oul: true } })

        dispatcher.sendWithLock('login', false, true, undefined, { eventKey: 'eid-replayed', rn: '7' })

        expect(mockInstanceManager.isOULInProgress).toBe(true)
        expect(mockInstanceManager.oulReqN).toBe(7)
        expect(mockInstanceManager.oulEventKey).toBe('eid-replayed')
      })

      test('should not take over the gate from a login already in progress', () => {
        backupWith({ 7: { q: 'login', eid: 'eid-replayed', oul: true } })

        dispatcher.sendWithLock('login', false, true, undefined, { eventKey: 'eid-replayed', rn: '7' })

        expect(mockInstanceManager.isOULInProgress).toBe(true)
        expect(mockInstanceManager.oulReqN).toBe(5)
        expect(mockInstanceManager.oulEventKey).toBe('eid-login')
      })

      test('should release a registered replayed login that is later dropped', () => {
        mockInstanceManager.isOULInProgress = false
        backupWith({ 7: { q: 'login', eid: 'eid-replayed', oul: true } })
        dispatcher.sendWithLock('login', false, true, undefined, { eventKey: 'eid-replayed', rn: '7' })

        // Its retry finds the entry gone (another tab acknowledged it)
        backupWith({})
        dispatcher.sendWithLock('login', false, true, undefined, { eventKey: 'eid-replayed', rn: '7' })

        expect(mockInstanceManager.isOULInProgress).toBe(false)
      })

      test('should keep waiting when a skipped request is not a login', () => {
        backupWith({})

        dispatcher.sendWithLock('event', false, false, 'evt', { eventKey: 'eid-evt', rn: 5 })

        expect(mockInstanceManager.isOULInProgress).toBe(true)
      })

      test('should register a replayed login when the browser has no Web Locks', () => {
        delete global.navigator.locks
        mockInstanceManager.isOULInProgress = false
        backupWith({ 7: { q: 'login', eid: 'eid-replayed', oul: true } })

        dispatcher.sendWithLock('login', false, true, undefined, { eventKey: 'eid-replayed', rn: '7' })

        expect(mockInstanceManager.isOULInProgress).toBe(true)
        expect(mockInstanceManager.oulReqN).toBe(7)
        expect(mockInstanceManager.oulEventKey).toBe('eid-replayed')
      })

      test('should register a replayed login when the lock request fails', async () => {
        Object.defineProperty(global.navigator, 'locks', {
          value: { request: jest.fn(() => Promise.reject(new DOMException('opaque origin', 'SecurityError'))) },
          configurable: true
        })
        mockInstanceManager.isOULInProgress = false
        backupWith({ 7: { q: 'login', eid: 'eid-replayed', oul: true } })

        dispatcher.sendWithLock('login', false, true, undefined, { eventKey: 'eid-replayed', rn: '7' })
        await flushPromises()

        expect(mockInstanceManager.isOULInProgress).toBe(true)
        expect(mockInstanceManager.oulReqN).toBe(7)
        expect(mockInstanceManager.oulEventKey).toBe('eid-replayed')
      })
    })

    describe('sendWithLock gcookie wait budget', () => {
      const waitLogs = () => dispatcher.logger.debug.mock.calls.filter(([msg]) => typeof msg === 'string' && msg.startsWith('retrying fire request')).length

      beforeEach(() => {
        Object.defineProperty(global.navigator, 'locks', {
          value: { request: jest.fn((name, opts, onGrant) => onGrant({ name })) },
          configurable: true
        })
        dispatcher.device = { gcookie: null }
        mockInstanceManager.state.globalCache.REQ_N = 2
        mockInstanceManager.state.globalCache.RESP_N = 0
        mockInstanceManager.storage.readFromLSorCookie.mockImplementation((key) => key === LCOOKIE_NAME ? { 5: { q: 'x' } } : null)
      })

      afterEach(() => {
        delete global.navigator.locks
      })

      test('should stop waiting and send after MAX_TRIES for a keyed regular request', () => {
        dispatcher.sendWithLock('evt', false, false, 'evt', { eventKey: 'eid-7', rn: 5 })

        jest.advanceTimersByTime(MAX_TRIES * 50)
        expect(waitLogs()).toBe(MAX_TRIES - 1)
        expect(navigator.locks.request).toHaveBeenCalledTimes(MAX_TRIES)
        expect(addToURL).toHaveBeenCalledWith(expect.any(String), 'tries', MAX_TRIES)

        jest.advanceTimersByTime(50 * 10)
        expect(waitLogs()).toBe(MAX_TRIES - 1)
      })

      test('should wait once and then send for a keyed WZRK_FETCH request', () => {
        dispatcher.sendWithLock('fetch', false, false, WZRK_FETCH, { eventKey: 'eid-8', rn: 5 })
        expect(addToURL).not.toHaveBeenCalledWith(expect.any(String), 'tries', expect.anything())

        jest.runOnlyPendingTimers()
        expect(waitLogs()).toBe(1)
        expect(addToURL).toHaveBeenCalledWith(expect.any(String), 'tries', MAX_TRIES)

        jest.runOnlyPendingTimers()
        expect(waitLogs()).toBe(1)
      })
    })

    describe('sendWithLock gcookie wait uses the request own number', () => {
      const sentTries = (marker) => addToURL.mock.calls.some(([url, key]) => key === 'tries' && url.startsWith(marker))

      beforeEach(() => {
        dispatcher.device = { gcookie: null }
        mockInstanceManager.state.globalCache.REQ_N = 2
        mockInstanceManager.state.globalCache.RESP_N = 0
        mockInstanceManager.storage.readFromLSorCookie.mockReturnValue(null)
      })

      afterEach(() => {
        delete global.navigator.locks
      })

      const grantSync = () => Object.defineProperty(global.navigator, 'locks', {
        value: { request: jest.fn((name, opts, onGrant) => onGrant({ name })) },
        configurable: true
      })

      test('should send the first request without waiting even when REQ_N already counts a later one', () => {
        grantSync()

        dispatcher.sendWithLock('page', false, false, 'page', { eventKey: 'eid-p', rn: 1, ownReqN: 1, isLiveSend: true })

        expect(sentTries('page')).toBe(true)
      })

      test('should make a later request wait for the earlier response', () => {
        grantSync()

        dispatcher.sendWithLock('second', false, false, 'evt', { eventKey: 'eid-s', rn: 2, ownReqN: 2, isLiveSend: true })

        expect(sentTries('second')).toBe(false)
        jest.advanceTimersByTime(50)
        expect(dispatcher.logger.debug).toHaveBeenCalledWith(expect.stringContaining('retrying fire request for url: second'))
      })

      test('should send the page request and hold WZRK_FETCH when both are queued before the async lock runs', async () => {
        Object.defineProperty(global.navigator, 'locks', {
          value: { request: jest.fn((name, opts, onGrant) => Promise.resolve().then(() => onGrant({ name }))) },
          configurable: true
        })

        // Same order as pageChanged(): page request, then WZRK_FETCH, each bumping REQ_N before any lock callback runs
        mockInstanceManager.state.globalCache.REQ_N = 1
        dispatcher.sendWithLock('page', false, false, undefined, { eventKey: 'eid-p', rn: 1, ownReqN: 1, isLiveSend: true })
        mockInstanceManager.state.globalCache.REQ_N = 2
        dispatcher.sendWithLock('fetch', false, false, WZRK_FETCH, { eventKey: 'eid-f', rn: 2, ownReqN: 2, isLiveSend: true })

        await flushPromises()

        expect(sentTries('page')).toBe(true)
        expect(sentTries('fetch')).toBe(false)
      })
    })

    describe('invalid gcookie value', () => {
      test('should retry request 50 times', () => {
        dispatcher.device = { gcookie: null }
        mockInstanceManager.state.globalCache.REQ_N = 2
        mockInstanceManager.state.globalCache.RESP_N = 0

        // sendOULFlag=false so retry logic applies (OUL requests skip retry)
        dispatcher.fireRequest('some', true, false)
        jest.advanceTimersByTime(49 * 50)
        expect(dispatcher.logger.debug).toHaveBeenNthCalledWith(49, expect.stringContaining('retrying fire request'))
      })
    })
  })

  describe('EIT JSONP Fallback Mechanism', () => {
    beforeEach(() => {
      jest.clearAllMocks()
      localStorage.clear()
      createDispatcher()
    })

    describe('isEITFallbackActive', () => {
      test('should return false when fallback flag is not set', () => {
        mockInstanceManager.storage.read.mockReturnValue(false)
        expect(dispatcher.isEITFallbackActive()).toBe(false)
      })

      test('should return true when fallback flag is set', () => {
        mockInstanceManager.storage.read.mockReturnValue(true)
        expect(dispatcher.isEITFallbackActive()).toBe(true)
      })

      test('should return false when localStorage is not supported', () => {
        mockInstanceManager.storage._isLocalStorageSupported.mockReturnValue(false)
        expect(dispatcher.isEITFallbackActive()).toBe(false)
      })
    })

    describe('setEITFallback', () => {
      test('should set fallback flag in localStorage', () => {
        dispatcher.setEITFallback()
        expect(mockInstanceManager.storage.save).toHaveBeenCalledWith(CT_EIT_FALLBACK, true)
        expect(dispatcher.logger.debug).toHaveBeenCalledWith(
          'EIT fallback flag set - subsequent requests will use JSONP'
        )
      })

      test('should not set flag when localStorage is not supported', () => {
        mockInstanceManager.storage._isLocalStorageSupported.mockReturnValue(false)
        dispatcher.setEITFallback()
        expect(mockInstanceManager.storage.save).not.toHaveBeenCalled()
      })
    })

    describe('clearEITFallback', () => {
      test('should remove fallback flag from localStorage', () => {
        dispatcher.clearEITFallback()
        expect(mockInstanceManager.storage.remove).toHaveBeenCalledWith(CT_EIT_FALLBACK)
      })

      test('should not remove flag when localStorage is not supported', () => {
        mockInstanceManager.storage._isLocalStorageSupported.mockReturnValue(false)
        dispatcher.clearEITFallback()
        expect(mockInstanceManager.storage.remove).not.toHaveBeenCalled()
      })
    })

    describe('session reset behavior', () => {
      test('clearEITFallback should be called to reset fallback on new session', () => {
        mockInstanceManager.storage.save.mockClear()
        dispatcher.setEITFallback()
        expect(mockInstanceManager.storage.save).toHaveBeenCalledWith(CT_EIT_FALLBACK, true)

        mockInstanceManager.storage.remove.mockClear()
        dispatcher.clearEITFallback()
        expect(mockInstanceManager.storage.remove).toHaveBeenCalledWith(CT_EIT_FALLBACK)
      })
    })

    describe('fallback flag interaction with encryption setting', () => {
      test('isEITFallbackActive returns correct value based on storage read', () => {
        mockInstanceManager.storage.read.mockReturnValue(false)
        expect(dispatcher.isEITFallbackActive()).toBe(false)

        mockInstanceManager.storage.read.mockReturnValue(true)
        expect(dispatcher.isEITFallbackActive()).toBe(true)
      })

      test('setEITFallback saves the correct key and value', () => {
        dispatcher.setEITFallback()
        expect(mockInstanceManager.storage.save).toHaveBeenCalledWith(CT_EIT_FALLBACK, true)
      })

      test('clearEITFallback removes the correct key', () => {
        dispatcher.clearEITFallback()
        expect(mockInstanceManager.storage.remove).toHaveBeenCalledWith(CT_EIT_FALLBACK)
      })
    })
  })

  describe('retry mechanism', () => {
    let retryDispatcher
    let retryMockInstanceManager

    // Pulls the delay in ms out of a "Retrying request in <ms>ms: <url>" debug log call
    const lastRetryDelay = () => {
      const call = retryDispatcher.logger.debug.mock.calls
        .find(c => typeof c[0] === 'string' && c[0].startsWith('Retrying request in'))
      return call ? parseInt(call[0].match(/Retrying request in (\d+)ms/)[1]) : undefined
    }

    beforeEach(() => {
      jest.clearAllMocks()

      retryDispatcher = createDispatcher({
        enableEncryptionInTransit: false,
        enableFetchApi: false
      })

      retryMockInstanceManager = mockInstanceManager

      // handleFetchResponse is already the real method from createDispatcher()

      addToURL.mockImplementation((url, key, value) => `${url}&${key}=${value}`)
      compressData.mockImplementation(data => data)

      window.$WZRK_WR = {
        tr: jest.fn(),
        s: jest.fn(),
        enableWebPush: jest.fn()
      }
    })

    afterEach(() => {
      jest.clearAllTimers()
      jest.restoreAllMocks()
      delete global.fetch
    })

    describe('JSONP retry (script tag onerror)', () => {
      let createdScripts

      beforeEach(() => {
        retryDispatcher.device = { gcookie: 'gc123' }
        retryMockInstanceManager.state.blockRequest = false
        retryMockInstanceManager.state.isOptInRequest = false
        retryMockInstanceManager.state.globalCache = { REQ_N: 0, RESP_N: 0 }

        createdScripts = []
        document.getElementsByClassName = jest.fn().mockReturnValue([])
        document.createElement = jest.fn().mockImplementation(() => {
          const script = { setAttribute: jest.fn(), async: true }
          createdScripts.push(script)
          return script
        })
        document.getElementsByTagName = jest.fn().mockReturnValue([{ appendChild: jest.fn() }])
      })

      test('should attach an onerror handler on the injected script that schedules a retry', async () => {
        retryDispatcher.fireRequest('http://x.com?d=abc')
        await flushPromises()

        expect(createdScripts.length).toBe(1)
        expect(typeof createdScripts[0].onerror).toBe('function')

        createdScripts[0].onerror()
        // retry is scheduled behind a delay, so no new script is injected synchronously
        expect(createdScripts.length).toBe(1)

        jest.advanceTimersByTime(MAX_RETRY_DELAY_MS)

        expect(createdScripts.length).toBe(2)
        expect(createdScripts[1].setAttribute).toHaveBeenCalledWith('src', expect.stringContaining('http://x.com?d=abc'))
      })

      test('should use a delay within the 50%-100% jitter window of the initial retry delay for the first retry', async () => {
        retryDispatcher.fireRequest('http://x.com?d=abc')
        await flushPromises()

        jest.spyOn(Math, 'random').mockReturnValue(0)
        createdScripts[0].onerror()

        jest.advanceTimersByTime(INITIAL_RETRY_DELAY_MS / 2 - 1)
        expect(createdScripts.length).toBe(1)

        jest.advanceTimersByTime(1)
        expect(createdScripts.length).toBe(2)
      })

      test('should double the retry delay on each successive failure (exponential backoff)', async () => {
        jest.spyOn(Math, 'random').mockReturnValue(0) // removes jitter randomness -> delay = retryDelay * 0.5

        retryDispatcher.fireRequest('http://x.com?d=abc')
        await flushPromises()

        const delays = []
        for (let i = 0; i < 4; i++) {
          retryDispatcher.logger.debug.mockClear()
          createdScripts[createdScripts.length - 1].onerror()
          jest.advanceTimersByTime(MAX_RETRY_DELAY_MS)
          delays.push(lastRetryDelay())
        }

        expect(delays).toEqual([
          INITIAL_RETRY_DELAY_MS * 0.5,
          INITIAL_RETRY_DELAY_MS * 2 * 0.5,
          INITIAL_RETRY_DELAY_MS * 4 * 0.5,
          INITIAL_RETRY_DELAY_MS * 8 * 0.5
        ])
      })

      test('should cap the retry delay at MAX_RETRY_DELAY_MS and restart from the initial delay on the following retry', async () => {
        jest.spyOn(Math, 'random').mockReturnValue(0) // removes jitter randomness -> delay = retryDelay * 0.5

        retryDispatcher.fireRequest('http://x.com?d=abc')
        await flushPromises()

        // Enough consecutive failures for 1000 * 2^n to exceed MAX_RETRY_DELAY_MS and get capped
        let cappedDelay
        for (let i = 0; i < 12; i++) {
          retryDispatcher.logger.debug.mockClear()
          createdScripts[createdScripts.length - 1].onerror()
          jest.advanceTimersByTime(MAX_RETRY_DELAY_MS)
          cappedDelay = lastRetryDelay()
        }
        expect(cappedDelay).toBe(MAX_RETRY_DELAY_MS * 0.5)

        // The very next retry after hitting the cap should restart from the initial delay
        retryDispatcher.logger.debug.mockClear()
        createdScripts[createdScripts.length - 1].onerror()
        jest.advanceTimersByTime(MAX_RETRY_DELAY_MS)
        expect(lastRetryDelay()).toBe(INITIAL_RETRY_DELAY_MS * 0.5)
      })
    })

    describe('JSONP fallback retry (server rejects encryption in transit)', () => {
      let createdScripts

      beforeEach(() => {
        createdScripts = []
        document.getElementsByClassName = jest.fn().mockReturnValue([])
        document.createElement = jest.fn().mockImplementation(() => {
          const script = { setAttribute: jest.fn(), async: true }
          createdScripts.push(script)
          return script
        })
        document.getElementsByTagName = jest.fn().mockReturnValue([{ appendChild: jest.fn() }])
      })

      test('should retry the original (unencrypted) url via JSONP, with its own retry-capable onerror handler', async () => {
        global.fetch = jest.fn().mockResolvedValue({
          ok: false,
          status: 402,
          statusText: 'Payment Required',
          headers: { get: () => null }
        })

        retryDispatcher.handleFetchResponse('http://x.com?d=encrypted', 'http://x.com?d=original')
        await flushPromises()

        expect(createdScripts.length).toBe(1)
        expect(createdScripts[0].setAttribute).toHaveBeenCalledWith('src', 'http://x.com?d=original')
        expect(typeof createdScripts[0].onerror).toBe('function')

        createdScripts[0].onerror()
        jest.advanceTimersByTime(MAX_RETRY_DELAY_MS)

        expect(createdScripts.length).toBe(2)
      })

      describe('keyed request (lock held)', () => {
        const lockCtx = { url: 'http://x.com?d=raw', skipARP: false, sendOULFlag: false, evtName: undefined, lockOpts: { eventKey: 'eid-f', rn: 1, retryAttempt: 0 } }

        beforeEach(() => {
          global.fetch = jest.fn().mockResolvedValue({
            ok: false,
            status: 402,
            statusText: 'Payment Required',
            headers: { get: () => null }
          })
        })

        test('should not settle the attempt, and so not release the lock, until the fallback script loads', async () => {
          let settled = false
          retryDispatcher.handleFetchResponse('http://x.com?d=encrypted', 'http://x.com?d=original', 0, lockCtx).then(() => { settled = true })
          await flushPromises()
          await flushPromises()

          expect(createdScripts.length).toBe(1)
          expect(settled).toBe(false)

          createdScripts[0].onload()
          await flushPromises()
          await flushPromises()

          expect(settled).toBe(true)
        })

        test('should retry a failed fallback through sendWithLock instead of re-injecting the script', async () => {
          const sendWithLock = jest.spyOn(retryDispatcher, 'sendWithLock').mockImplementation(() => {})
          retryDispatcher.handleFetchResponse('http://x.com?d=encrypted', 'http://x.com?d=original', 0, lockCtx)
          await flushPromises()
          await flushPromises()

          createdScripts[0].onerror()
          jest.advanceTimersByTime(MAX_RETRY_DELAY_MS)

          expect(createdScripts.length).toBe(1)
          expect(sendWithLock).toHaveBeenCalledWith('http://x.com?d=raw', false, false, undefined, expect.objectContaining({ eventKey: 'eid-f', rn: 1, isLiveSend: false, retryAttempt: 1 }))
          sendWithLock.mockRestore()
        })
      })
    })

    describe('Fetch retry (network errors via handleFetchResponse)', () => {
      const failedResponse = (status = 500, statusText = 'Internal Server Error') => ({
        ok: false,
        status,
        statusText,
        headers: { get: () => null }
      })

      const okResponse = (body = '{}') => ({
        ok: true,
        headers: { get: () => null },
        text: () => Promise.resolve(body)
      })

      test('should retry via fetch when the response is not ok', async () => {
        global.fetch = jest.fn().mockResolvedValue(failedResponse())

        retryDispatcher.handleFetchResponse('http://x.com?d=abc', 'http://x.com?d=abc')
        await flushPromises()

        expect(global.fetch).toHaveBeenCalledTimes(1)
        expect(retryDispatcher.logger.error).toHaveBeenCalledWith('Network response was not ok', expect.any(Error))

        jest.advanceTimersByTime(MAX_RETRY_DELAY_MS)
        await flushPromises()

        expect(global.fetch).toHaveBeenCalledTimes(2)
        expect(global.fetch).toHaveBeenNthCalledWith(2, 'http://x.com?d=abc', expect.any(Object))
      })

      test('should keep retrying across multiple consecutive network failures', async () => {
        global.fetch = jest.fn().mockResolvedValue(failedResponse())

        retryDispatcher.handleFetchResponse('http://x.com?d=abc', 'http://x.com?d=abc')
        await flushPromises()

        for (let i = 0; i < 3; i++) {
          jest.advanceTimersByTime(MAX_RETRY_DELAY_MS)
          await flushPromises()
        }

        expect(global.fetch).toHaveBeenCalledTimes(4)
      })

      describe('opt-in retry under an opt-out gcookie', () => {
        beforeEach(() => {
          Object.defineProperty(global.navigator, 'locks', {
            value: { request: jest.fn((name, opts, onGrant) => onGrant({ name })) },
            configurable: true
          })
          retryDispatcher.enableFetchApi = true
          retryDispatcher.device = { gcookie: '123' + OPTOUT_COOKIE_ENDSWITH }
          // The shared flag was already consumed when the opt-in was enqueued
          retryMockInstanceManager.state.isOptInRequest = false
          retryMockInstanceManager.state.globalCache = { REQ_N: 1, RESP_N: 0 }
          retryMockInstanceManager.storage.readFromLSorCookie.mockImplementation((key) => key === LCOOKIE_NAME ? { 1: { q: 'optin', isOptIn: true } } : null)
        })

        afterEach(() => {
          delete global.navigator.locks
        })

        test('should retry an opt-in after a 5xx instead of dropping it', async () => {
          global.fetch = jest.fn().mockResolvedValue(failedResponse())

          retryDispatcher.sendWithLock('http://x.com?d=optin', false, false, undefined, { eventKey: 'eid-optin', rn: 1, ownReqN: 1, isOptIn: true, optInUser: '123', isLiveSend: true })
          await flushPromises()
          await flushPromises()
          expect(global.fetch).toHaveBeenCalledTimes(1)

          jest.advanceTimersByTime(INITIAL_RETRY_DELAY_MS)
          await flushPromises()
          await flushPromises()

          expect(global.fetch).toHaveBeenCalledTimes(2)
          expect(retryMockInstanceManager.storage.removeBackup).not.toHaveBeenCalled()
          expect(retryDispatcher.logger.debug).not.toHaveBeenCalledWith(expect.stringContaining('req dropped due to optout'))
        })

        test('should retry an opt-in as the user who made it after the app switches to another opted-out user', async () => {
          global.fetch = jest.fn().mockResolvedValue(failedResponse())

          retryDispatcher.sendWithLock('http://x.com?d=optin', false, false, undefined, { eventKey: 'eid-optin', rn: 1, ownReqN: 1, isOptIn: true, optInUser: '123', isLiveSend: true })
          await flushPromises()
          await flushPromises()
          expect(global.fetch).toHaveBeenCalledTimes(1)

          retryDispatcher.device.gcookie = 'guid-B' + OPTOUT_COOKIE_ENDSWITH
          jest.advanceTimersByTime(INITIAL_RETRY_DELAY_MS)
          await flushPromises()
          await flushPromises()

          expect(global.fetch).toHaveBeenCalledTimes(2)
          expect(global.fetch.mock.calls[1][0]).toContain('gc=123' + OPTOUT_COOKIE_ENDSWITH)
          expect(global.fetch.mock.calls[1][0]).not.toContain('guid-B')
          expect(retryDispatcher.logger.debug).not.toHaveBeenCalledWith(expect.stringContaining('req dropped due to optout'))
        })
      })

      test('should stop retrying once a subsequent attempt succeeds', async () => {
        global.fetch = jest.fn()
          .mockResolvedValueOnce(failedResponse())
          .mockResolvedValueOnce(okResponse())

        retryDispatcher.handleFetchResponse('http://x.com?d=abc', 'http://x.com?d=abc')
        await flushPromises()

        jest.advanceTimersByTime(MAX_RETRY_DELAY_MS)
        await flushPromises()
        expect(global.fetch).toHaveBeenCalledTimes(2)

        jest.advanceTimersByTime(MAX_RETRY_DELAY_MS)
        await flushPromises()
        // no further retry scheduled after a successful response
        expect(global.fetch).toHaveBeenCalledTimes(2)
      })

      test('should not retry for a 402/419 (encryption disabled) response - it falls back to JSONP instead', async () => {
        global.fetch = jest.fn().mockResolvedValue(failedResponse(419, 'Encryption not enabled'))
        document.getElementsByClassName = jest.fn().mockReturnValue([])
        document.createElement = jest.fn().mockReturnValue({ setAttribute: jest.fn(), async: true })
        document.getElementsByTagName = jest.fn().mockReturnValue([{ appendChild: jest.fn() }])

        retryDispatcher.handleFetchResponse('http://x.com?d=encrypted', 'http://x.com?d=original')
        await flushPromises()

        jest.advanceTimersByTime(MAX_RETRY_DELAY_MS)
        await flushPromises()

        // still only the original call - the retry went via JSONP, not another fetch
        expect(global.fetch).toHaveBeenCalledTimes(1)
      })
    })
  })
})
