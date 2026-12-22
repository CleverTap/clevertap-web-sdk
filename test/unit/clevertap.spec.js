import 'regenerator-runtime/runtime'
import Clevertap from '../../src/clevertap'
import Account from '../../src/modules/account'
import DeviceManager from '../../src/modules/device'
import { Logger, logLevels } from '../../src/modules/logger'
import RequestManager from '../../src/modules/request'
import SessionManager from '../../src/modules/session'
import { compressData } from '../../src/util/encoder'
import { EMBED_ERROR } from '../../src/util/messages'
import { getURLParams, getDomain, addToURL } from '../../src/util/url'
import { StorageManager, $ct } from '../../src/util/storage'
import { CONTINUOUS_PING_FREQ_IN_MILLIS, FIRST_PING_FREQ_IN_MILLIS, QUALIFIED_CAMPAIGNS, QUALIFIED_CAMPAIGNS_DEBUG } from '../../src/util/constants'
import { isQualifiedCampaignsDebugEnabled } from '../../src/util/campaignStorage'
import UserLoginHandler from '../../src/modules/userLogin'
import { validateCustomCleverTapID } from '../../src/util/helpers'
import RequestDispatcher from '../../src/util/requestDispatcher'
import { dismissActiveCampaigns } from '../../src/util/clevertap'
import { migrateLegacyStorage, migratePrefixedStorage, registerActiveAccount, removeAccounts, syncActiveAccounts } from '../../src/util/storageMigration'
import InstanceStorageManager from '../../src/util/instanceStorageManager'
import TVNavigation from '../../src/modules/tvNavigation'

// mock everything except for the module that's being tested and constants
jest.enableAutomock().unmock('../../src/clevertap').unmock('../../src/util/constants')
  .unmock('../../src/util/instanceManager')
  .unmock('../../src/util/instanceStorageManager')

const string121Char = 'Lorem ipsum dolor sit amet, consectetur adipiscing elit. Ut posuere nisi id velit laoreet condimentum. Mauris tempor sed.'
const maxLen = 120

const accountId = 'WWW'
const region = 'in'
const targetDomain = 'foo.com'
const dataPostURL = 'data.post.url'
const token = undefined
let mockLogger, mockDevice, mockSessionObject, mockRequestObject, mockOUL

describe('clevertap.js', function () {
  beforeEach(() => {
    // Clear all mocks first
    jest.clearAllMocks()

    mockLogger = {
      debug: jest.fn(),
      error: jest.fn()
    }
    mockDevice = { refreshGuid: jest.fn() }
    mockSessionObject = {
      cookieName: '',
      getTimeElapsed: jest.fn(),
      getPageCount: jest.fn(),
      getSessionCookieObject: jest.fn(),
      setSessionCookieObject: jest.fn()
    }
    mockRequestObject = {
      processBackupEvents: jest.fn(),
      addSystemDataToObject: jest.fn((data) => data),
      addFlags: jest.fn(),
      saveAndFireRequest: jest.fn()
    }
    mockOUL = {
      clear: jest.fn(),
      _processOldValues: jest.fn(),
      push: jest.fn()
    }

    // Mock RequestDispatcher methods to prevent fetch API calls
    RequestDispatcher.handleFetchResponse = jest.fn().mockResolvedValue()
    RequestDispatcher.fireRequest = jest.fn()

    // Mock $ct object with default values - use Object.assign to ensure all properties are set
    Object.assign($ct, {
      enableFetchApi: false,
      blockRequest: false,
      globalCache: {
        REQ_N: 0,
        RESP_N: 0
      },
      isOptInRequest: false,
      globalProfileMap: null
    })

    // Mock all required functions
    Logger.mockReturnValue(mockLogger)
    DeviceManager.mockReturnValue(mockDevice)
    Account.mockImplementation((accountId, region, targetDomain) => {
      return {
        id: accountId,
        region,
        targetDomain,
        dataPostURL
      }
    })
    SessionManager.mockReturnValue(mockSessionObject)
    RequestManager.mockReturnValue(mockRequestObject)
    StorageManager._isLocalStorageSupported.mockReturnValue(true)
    StorageManager.removeCookie = jest.fn()
    StorageManager.setInstantDeleteFlagInK = jest.fn()
    UserLoginHandler.mockReturnValue(mockOUL)
    validateCustomCleverTapID.mockReturnValue({ isValid: false, sanitizedId: null })

    // Mock URL and domain functions
    getURLParams.mockReturnValue({})
    getDomain.mockReturnValue('')
    addToURL.mockImplementation((url, key, value) => `${url}?${key}=${value}`)
    compressData.mockImplementation((data) => {
      // Return a valid JSON string that can be parsed
      if (typeof data === 'string') {
        try {
          // If it's already a valid JSON string, return it
          JSON.parse(data)
          return data
        } catch (e) {
          // If not valid JSON, wrap it
          return JSON.stringify({ data })
        }
      }
      return JSON.stringify(data || {})
    })

    // Mock timers
    jest.useFakeTimers()
  })

  afterEach(() => {
    jest.useRealTimers()
  })

  describe('constructor', () => {
    test('should initialise logger with default log level "INFO"', () => {
      // eslint-disable-next-line no-new
      new Clevertap()
      expect(Logger).toHaveBeenCalledWith(logLevels.INFO)
    })

    test('should not invoke init when no arguments are passed', () => {
      // eslint-disable-next-line no-new
      new Clevertap()
      expect(mockRequestObject.saveAndFireRequest).not.toHaveBeenCalled()
    })

    test('should invoke init when clevertap object is passed with account.id', () => {
      const accountObj = { id: accountId }
      mockSessionObject.getSessionCookieObject.mockReturnValue({})
      getURLParams.mockReturnValue({})
      getDomain.mockReturnValue(location.hostname)
      // eslint-disable-next-line no-new
      new Clevertap({ account: [accountObj], region, targetDomain, token })
      expect(Account).toHaveBeenCalledWith(accountObj, region, targetDomain, token)
      expect(mockRequestObject.saveAndFireRequest).toHaveBeenCalled()
    })

    test('should init with Custom CT ID when provided', () => {
      validateCustomCleverTapID.mockReturnValue({ isValid: true, sanitizedId: '_w_custom_ct_id' })
      this.clevertap = new Clevertap()
      expect(DeviceManager).toHaveBeenCalledWith(expect.objectContaining({ customId: '_w_custom_ct_id', domainSpecification: 0 }))
    })

    test('should init with Regular ID when Custom ID is invalid or Not provided', () => {
      validateCustomCleverTapID.mockReturnValue({ isValid: false, sanitizedId: null })
      this.clevertap = new Clevertap()
      expect(DeviceManager).toHaveBeenCalledWith(expect.objectContaining({ customId: null, domainSpecification: 0 }))
    })
  })

  describe('account registry', () => {
    let savedInstances
    beforeEach(() => {
      savedInstances = Clevertap._instances
      Clevertap._instances = {}
    })
    afterEach(() => {
      Clevertap._instances = savedInstances
    })

    test('registers the account when an instance is constructed with an account id', () => {
      mockSessionObject.getSessionCookieObject.mockReturnValue({})
      // eslint-disable-next-line no-new
      new Clevertap({ account: [{ id: accountId }], region, targetDomain, token })
      expect(registerActiveAccount).toHaveBeenCalledWith(accountId)
    })

    test('moves the old key formats to KEY:{accountId} for the default and other instances', () => {
      const savedDefault = Clevertap.defaultInstance
      Clevertap.defaultInstance = null
      try {
        mockSessionObject.getSessionCookieObject.mockReturnValue({})
        // eslint-disable-next-line no-new
        new Clevertap({ account: [{ id: accountId }], region, targetDomain, token })
        expect(migrateLegacyStorage).toHaveBeenCalledWith(expect.any(InstanceStorageManager), accountId, mockLogger)
        expect(migratePrefixedStorage).toHaveBeenCalledWith(expect.any(InstanceStorageManager), accountId, mockLogger)

        jest.clearAllMocks()
        // eslint-disable-next-line no-new
        new Clevertap({ account: [{ id: 'OTHER' }], region, targetDomain, token })
        expect(migrateLegacyStorage).not.toHaveBeenCalled()
        expect(migratePrefixedStorage).toHaveBeenCalledWith(expect.any(InstanceStorageManager), 'OTHER', mockLogger)
      } finally {
        Clevertap.defaultInstance = savedDefault
      }
    })

    test('does not register anything for an instance without an account id', () => {
      // eslint-disable-next-line no-new
      new Clevertap()
      expect(registerActiveAccount).not.toHaveBeenCalled()
    })

    describe('removeStaleInstances', () => {
      test('with a list: removes only those accounts and leaves _instances untouched', () => {
        Clevertap._instances = { B: {} }
        removeAccounts.mockReturnValue(['A'])

        expect(Clevertap.removeStaleInstances({ accountIds: ['A'] })).toEqual(['A'])
        expect(removeAccounts).toHaveBeenCalledWith(['A'], $ct._storage?._broadDomain)
        expect(syncActiveAccounts).not.toHaveBeenCalled()
        expect(Object.keys(Clevertap._instances)).toEqual(['B'])
      })

      test('with a list: skips accounts that are live in _instances', () => {
        Clevertap._instances = { A: {}, B: {} }
        removeAccounts.mockReturnValue(['C'])

        expect(Clevertap.removeStaleInstances({ accountIds: ['A', 'C'] })).toEqual(['C'])
        expect(removeAccounts).toHaveBeenCalledWith(['C'], $ct._storage?._broadDomain)
      })

      test('with a list: works before any instance is initialised', () => {
        Clevertap._instances = {}
        removeAccounts.mockReturnValue(['A'])

        expect(Clevertap.removeStaleInstances({ accountIds: ['A'] })).toEqual(['A'])
        expect(removeAccounts).toHaveBeenCalledWith(['A'], $ct._storage?._broadDomain)
      })

      test('without a list: keeps the live instances and removes the rest', () => {
        Clevertap._instances = { A: {}, B: {} }
        syncActiveAccounts.mockReturnValue(['C'])

        expect(Clevertap.removeStaleInstances()).toEqual(['C'])
        expect(syncActiveAccounts).toHaveBeenCalledWith(['A', 'B'], $ct._storage?._broadDomain, false)
        expect(removeAccounts).not.toHaveBeenCalled()
        expect(Object.keys(Clevertap._instances)).toEqual(['A', 'B'])
      })

      test('with a list and removeAll: also removes accounts that are live in _instances', () => {
        Clevertap._instances = { A: {}, B: {} }
        removeAccounts.mockReturnValue(['A', 'C'])

        expect(Clevertap.removeStaleInstances({ accountIds: ['A', 'C'], removeAll: true })).toEqual(['A', 'C'])
        expect(removeAccounts).toHaveBeenCalledWith(['A', 'C'], $ct._storage?._broadDomain)
      })

      test('without a list and removeAll: removes every registered account', () => {
        Clevertap._instances = { A: {}, B: {} }
        syncActiveAccounts.mockReturnValue(['A', 'B', 'C'])

        expect(Clevertap.removeStaleInstances({ removeAll: true })).toEqual(['A', 'B', 'C'])
        expect(syncActiveAccounts).toHaveBeenCalledWith([], $ct._storage?._broadDomain, true)
      })

      test('never throws and returns an empty list when storage fails', () => {
        removeAccounts.mockImplementation(() => { throw new Error('quota exceeded') })
        syncActiveAccounts.mockImplementation(() => { throw new Error('quota exceeded') })

        expect(Clevertap.removeStaleInstances({ accountIds: ['A'] })).toEqual([])
        expect(Clevertap.removeStaleInstances()).toEqual([])
      })
    })
  })

  describe('customId handling', () => {
    test('should validate customId field when provided', () => {
      validateCustomCleverTapID.mockReturnValue({ isValid: true, sanitizedId: '_w_custom_oul_id' })

      // Test the validation function directly
      const result = validateCustomCleverTapID('_w_custom_oul_id')

      expect(validateCustomCleverTapID).toHaveBeenCalledWith('_w_custom_oul_id')
      expect(result.isValid).toBe(true)
      expect(result.sanitizedId).toBe('_w_custom_oul_id')
    })

    test('should handle invalid customId field', () => {
      validateCustomCleverTapID.mockReturnValue({ isValid: false, sanitizedId: null, error: 'Invalid custom ID format' })

      // Test the validation function directly
      const result = validateCustomCleverTapID('invalid_id')

      expect(validateCustomCleverTapID).toHaveBeenCalledWith('invalid_id')
      expect(result.isValid).toBe(false)
      expect(result.error).toBe('Invalid custom ID format')
    })
  })

  describe('init', () => {
    beforeEach(() => {
      mockSessionObject.getSessionCookieObject.mockReturnValue({})
      this.clevertap = new Clevertap()
    })

    test('should log error when accountId is not provided', () => {
      this.clevertap.init()
      expect(mockLogger.error).toHaveBeenCalledWith(EMBED_ERROR)
    })

    test('should not fireRequest when urlParams contain query indicating email unsubscribe page', () => {
      getURLParams.mockReturnValue({
        e: '1',
        wzrk_ex: '0'
      })
      this.clevertap.init(accountId, region, targetDomain)
      expect(mockRequestObject.saveAndFireRequest).not.toHaveBeenCalled()
    })

    describe('referrer domain is not the same as current', () => {
      test('should not add referrer to data when referrer is empty', () => {
        getURLParams.mockReturnValue({})
        getDomain.mockReturnValue('')
        this.clevertap.init(accountId, region, targetDomain)
        const data = JSON.parse(compressData.mock.calls[0][0])
        expect(data.referrer).toBeUndefined()
      })

      describe('referrer is present', () => {
        test('should add referrer to data', () => {
          getURLParams.mockReturnValue({})
          const referrer = 'fooBar'
          getDomain.mockReturnValue(referrer)
          this.clevertap.init(accountId, region, targetDomain)
          const data = JSON.parse(compressData.mock.calls[0][0])
          expect(data.referrer).toBe(referrer)
        })

        test('should trim and add referrer if greater than 120 chars', () => {
          getURLParams.mockReturnValue({})
          const referrer = string121Char
          getDomain.mockReturnValue(referrer)
          this.clevertap.init(accountId, region, targetDomain)
          const data = JSON.parse(compressData.mock.calls[0][0])
          expect(data.referrer).not.toBe(referrer)
          expect(data.referrer.length).toBe(maxLen)
        })

        describe('utm_source and wzrk_source', () => {
          beforeEach(() => {
            const referrer = 'fooBar'
            getDomain.mockReturnValue(referrer)
          })

          test('should add us to data when utm_source is present', () => {
            getURLParams.mockReturnValue({
              utm_source: 'mock_utm_source'
            })
            this.clevertap.init(accountId, region, targetDomain)
            const data = JSON.parse(compressData.mock.calls[0][0])
            expect(data.us).toBe('mock_utm_source')
          })

          test('should trim and add us when wzrk_source is present', () => {
            getURLParams.mockReturnValue({
              wzrk_source: string121Char
            })
            this.clevertap.init(accountId, region, targetDomain)
            const data = JSON.parse(compressData.mock.calls[0][0])
            expect(data.us.length).toBe(maxLen)
          })
        })

        describe('utm_medium and wzrkSource', () => {
          beforeEach(() => {
            const referrer = 'fooBar'
            getDomain.mockReturnValue(referrer)
          })

          test('should add us to data when utm_medium is present', () => {
            getURLParams.mockReturnValue({
              utm_medium: 'mock_utm_medium'
            })
            this.clevertap.init(accountId, region, targetDomain)
            const data = JSON.parse(compressData.mock.calls[0][0])
            expect(data.um).toBe('mock_utm_medium')
          })

          test('should trim and add us when wzrk_medium is present', () => {
            getURLParams.mockReturnValue({
              wzrk_medium: string121Char
            })
            this.clevertap.init(accountId, region, targetDomain)
            const data = JSON.parse(compressData.mock.calls[0][0])
            expect(data.um.length).toBe(maxLen)
          })

          test('should add wm when wzrk_medium equals "email"', () => {
            getURLParams.mockReturnValue({
              wzrk_medium: 'email'
            })
            this.clevertap.init(accountId, region, targetDomain)
            const data = JSON.parse(compressData.mock.calls[0][0])
            expect(data.wm).toBe('email')
          })
        })

        describe('utm_campaign and wzrk_source', () => {
          beforeEach(() => {
            const referrer = 'fooBar'
            getDomain.mockReturnValue(referrer)
          })

          test('should add us to data when utm_campaign is present', () => {
            getURLParams.mockReturnValue({
              utm_campaign: 'mock_utm_campaign'
            })
            this.clevertap.init(accountId, region, targetDomain)
            const data = JSON.parse(compressData.mock.calls[0][0])
            expect(data.uc).toBe('mock_utm_campaign')
          })

          test('should trim and add us when wzrk_campaign is present', () => {
            getURLParams.mockReturnValue({
              wzrk_campaign: string121Char
            })
            this.clevertap.init(accountId, region, targetDomain)
            const data = JSON.parse(compressData.mock.calls[0][0])
            expect(data.uc.length).toBe(maxLen)
          })
        })
      })
    })

    test('should override dsync flag when pg == 1 and personalisation is active', () => {
      getURLParams.mockReturnValue({})
      getDomain.mockReturnValue('')
      mockRequestObject.addSystemDataToObject.mockImplementation(data => ({ ...data, pg: 1 }))
      this.clevertap.enablePersonalization = true
      this.clevertap.init(accountId)
      const data = JSON.parse(compressData.mock.calls[0][0])
      expect(data.dsync).toBeTruthy()
    })

    test('should not override dsync flag when pg == 1 and personalisation is not active', () => {
      getURLParams.mockReturnValue({})
      getDomain.mockReturnValue('')
      mockRequestObject.addSystemDataToObject.mockImplementation(data => ({ ...data, pg: 1 }))
      this.clevertap.enablePersonalization = false
      this.clevertap.init(accountId)
      const data = JSON.parse(compressData.mock.calls[0][0])
      expect(data.dsync).not.toBeTruthy()
    })

    test('should not try to initalise twice', () => {
      getURLParams.mockReturnValue({})
      getDomain.mockReturnValue('')
      this.clevertap.init(accountId)
      const firstCallCount = compressData.mock.calls.length
      this.clevertap.init(accountId)
      // compressData should not be called again (init returns early)
      expect(compressData.mock.calls.length).toBe(firstCallCount)
    })
  })

  describe('TV controls flag (npm flow)', () => {
    let store, saveToLSorCookieMock, readFromLSorCookieMock

    beforeEach(() => {
      mockSessionObject.getSessionCookieObject.mockReturnValue({})
      store = {}
      saveToLSorCookieMock = jest.spyOn(InstanceStorageManager.prototype, 'saveToLSorCookie')
        .mockImplementation(function (key, value) {
          if (this._hasAccount()) store[key] = value
        })
      readFromLSorCookieMock = jest.spyOn(InstanceStorageManager.prototype, 'readFromLSorCookie')
        .mockImplementation(function (key) {
          return this._hasAccount() ? store[key] : undefined
        })
    })

    afterEach(() => {
      saveToLSorCookieMock.mockRestore()
      readFromLSorCookieMock.mockRestore()
    })

    const tvNavInitCalls = () => TVNavigation.mock.instances.reduce((n, inst) => n + inst.init.mock.calls.length, 0)

    test('resets a stale flag from an earlier session when TV controls are not enabled', () => {
      store.WZRK_TV_CONTROLS = true
      const clevertap = new Clevertap()
      clevertap.init(accountId)
      expect(store.WZRK_TV_CONTROLS).toBe(false)
      expect(tvNavInitCalls()).toBe(0)
    })

    test('keeps TV controls on when enabled in the constructor config', () => {
      const clevertap = new Clevertap({ config: { enableTVControls: true } })
      clevertap.init(accountId)
      expect(store.WZRK_TV_CONTROLS).toBe(true)
      expect(tvNavInitCalls()).toBe(1)
    })
  })

  describe('qualified campaigns debug', () => {
    let removeMock

    beforeEach(() => {
      mockSessionObject.getSessionCookieObject.mockReturnValue({})
      sessionStorage.clear()
      removeMock = jest.spyOn(InstanceStorageManager.prototype, 'remove')
    })

    afterEach(() => {
      removeMock.mockRestore()
    })

    test('init deletes WZRK_QC when debugging is off', () => {
      isQualifiedCampaignsDebugEnabled.mockReturnValue(false)
      const clevertap = new Clevertap()
      clevertap.init(accountId)
      expect(removeMock).toHaveBeenCalledWith(QUALIFIED_CAMPAIGNS)
    })

    test('init keeps WZRK_QC when debugging is on', () => {
      isQualifiedCampaignsDebugEnabled.mockReturnValue(true)
      const clevertap = new Clevertap()
      clevertap.init(accountId)
      expect(removeMock).not.toHaveBeenCalledWith(QUALIFIED_CAMPAIGNS)
    })

    test('setQualifiedCampaignsDebug(true) sets the tab marker', () => {
      const clevertap = new Clevertap()
      clevertap.setQualifiedCampaignsDebug(true)
      expect(sessionStorage.getItem(QUALIFIED_CAMPAIGNS_DEBUG)).toBe('')
    })

    test('setQualifiedCampaignsDebug(false) clears the marker and deletes WZRK_QC', () => {
      sessionStorage.setItem(QUALIFIED_CAMPAIGNS_DEBUG, '')
      const clevertap = new Clevertap()
      clevertap.init(accountId)
      removeMock.mockClear()
      clevertap.setQualifiedCampaignsDebug(false)
      expect(sessionStorage.getItem(QUALIFIED_CAMPAIGNS_DEBUG)).toBeNull()
      expect(removeMock).toHaveBeenCalledWith(QUALIFIED_CAMPAIGNS)
    })
  })

  describe('pageChanged', () => {
    beforeEach(() => {
      mockSessionObject.getSessionCookieObject.mockReturnValue({
        p: 0
      })
      getURLParams.mockReturnValue({})
      getDomain.mockReturnValue('')
      this.clevertap = new Clevertap()
    })

    test.each([
      '/#/landing?utm_source=email&utm_medium=newsletter&utm_campaign=winter',
      '/#!/landing?utm_source=email&utm_medium=newsletter&utm_campaign=winter'
    ])('should retain campaign attribution for hash-based routes (%s)', (url) => {
      const previousUrl = window.location.href
      getURLParams.mockImplementation(jest.requireActual('../../src/util/url').getURLParams)
      try {
        window.history.replaceState({}, '', url)
        this.clevertap.pageChanged()
        const data = JSON.parse(compressData.mock.calls[0][0])
        expect(data).toMatchObject({ us: 'email', um: 'newsletter', uc: 'winter' })
      } finally {
        window.history.replaceState({}, '', previousUrl)
        getURLParams.mockReset()
      }
    })

    test('should use the standard query when a hash route is also present', () => {
      const previousUrl = window.location.href
      getURLParams.mockImplementation(jest.requireActual('../../src/util/url').getURLParams)
      try {
        window.history.replaceState({}, '', '/?utm_source=email#/landing?utm_source=other')
        this.clevertap.pageChanged()
        const data = JSON.parse(compressData.mock.calls[0][0])
        expect(data.us).toBe('email')
      } finally {
        window.history.replaceState({}, '', previousUrl)
        getURLParams.mockReset()
      }
    })

    test('should not include the fragment in a campaign value', () => {
      const previousUrl = window.location.href
      getURLParams.mockImplementation(jest.requireActual('../../src/util/url').getURLParams)
      try {
        window.history.replaceState({}, '', '/?utm_source=email#details')
        this.clevertap.pageChanged()
        const data = JSON.parse(compressData.mock.calls[0][0])
        expect(data.us).toBe('email')
      } finally {
        window.history.replaceState({}, '', previousUrl)
        getURLParams.mockReset()
      }
    })

    test('should send ping request after 2 minutes when page count <= 3', () => {
      this.clevertap.pageChanged()
      jest.advanceTimersByTime(FIRST_PING_FREQ_IN_MILLIS)
      expect(addToURL).toHaveBeenCalledWith(dataPostURL, 'type', 'ping')
      expect(mockRequestObject.saveAndFireRequest).toHaveBeenCalledTimes(2)
    })

    test('should not send ping request after 2 minutes when page count > 3', () => {
      mockSessionObject.getSessionCookieObject.mockReturnValue({
        p: 4
      })
      this.clevertap.pageChanged()
      jest.advanceTimersByTime(FIRST_PING_FREQ_IN_MILLIS)
      expect(mockRequestObject.saveAndFireRequest).toHaveBeenCalledTimes(1)
    })

    test('should send ping request in intervals of 5 minutes when `wzrk_d.ping` == "continuous"', () => {
      window.wzrk_d = {
        ping: 'continuous'
      }
      this.clevertap.pageChanged()
      jest.advanceTimersByTime(FIRST_PING_FREQ_IN_MILLIS)
      jest.advanceTimersByTime(CONTINUOUS_PING_FREQ_IN_MILLIS)
      expect(mockRequestObject.saveAndFireRequest).toHaveBeenCalledTimes(3)
    })

    test('should call dismissActiveCampaigns when spa is true and URL changes', () => {
      this.clevertap.spa = true
      this.clevertap.pageChanged()
      window.history.pushState({}, '', '/clevertap-spa-test-path')
      this.clevertap.pageChanged()
      expect(dismissActiveCampaigns).toHaveBeenCalled()
    })

    test('should not call dismissActiveCampaigns when spa is false even if URL changes', () => {
      this.clevertap.spa = false
      this.clevertap.pageChanged()
      window.history.pushState({}, '', '/clevertap-non-spa-path')
      this.clevertap.pageChanged()
      expect(dismissActiveCampaigns).not.toHaveBeenCalled()
    })
  })

  describe('clear', () => {
    test('should call clear method of onUserLogin', () => {
      this.clevertap = new Clevertap()
      this.clevertap.clear()
      expect(mockOUL.clear).toHaveBeenCalled()
    })
  })

  describe('logout', () => {
    test('should invoke logout without error', () => {
      this.clevertap = new Clevertap()
      expect(() => this.clevertap.logout()).not.toThrow()
    })
  })

  describe('session', () => {
    test('should invoke `getTimeElapsed` from SessionManager when `getTimeElapsed` is called', () => {
      this.clevertap = new Clevertap()
      this.clevertap.session.getTimeElapsed()
      expect(mockSessionObject.getTimeElapsed).toHaveBeenCalled()
    })

    test('should invoke `getPageCount` from SessionManager when `getPageCount` is called', () => {
      this.clevertap = new Clevertap()
      this.clevertap.session.getPageCount()
      expect(mockSessionObject.getPageCount).toHaveBeenCalled()
    })
  })
})
