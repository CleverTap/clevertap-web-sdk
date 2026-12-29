import 'regenerator-runtime/runtime'
import {
  addToLocalProfileMap,
  arp,
  closeIframe,
  dismissActiveCampaigns,
  getCampaignObject,
  getCampaignObjForLc,
  isProfileValid,
  processFBUserObj,
  processGPlusUserObj,
  saveCampaignObject
} from '../../../src/util/clevertap'
import { ARP_COOKIE, ARP_ENCODED_ZERO_ID, CAMP_COOKIE_NAME, PR_COOKIE } from '../../../src/util/constants'
import { convertToWZRKDate, setDate } from '../../../src/util/datetime'
import {
  AGE_ERROR,
  DOB_ERROR,
  EDUCATION_ERROR,
  EMPLOYED_ERROR,
  GENDER_ERROR,
  MARRIED_ERROR,
  PHONE_FORMAT_ERROR
} from '../../../src/util/messages'
import { $ct } from '../../../src/util/storage'
import RequestDispatcher from '../../../src/util/requestDispatcher'

jest.enableAutomock().unmock('../../../src/util/clevertap').unmock('../../../src/util/constants')
  .unmock('../../../src/util/datatypes').unmock('../../../src/util/messages')
  .unmock('../../../src/util/campaignStorage')

// Every helper now works on the storage of the instance that owns it
const mockStorage = {
  _isLocalStorageSupported: jest.fn(),
  save: jest.fn(),
  read: jest.fn(),
  readFromLSorCookie: jest.fn(),
  saveToLSorCookie: jest.fn()
}
const mockInstanceManager = { storage: mockStorage, state: $ct }

describe('util/clevertap', function () {
  beforeEach(() => {
    // Clear all mocks
    jest.clearAllMocks()
    Object.values(mockStorage).forEach(fn => fn.mockReset())

    // Mock RequestDispatcher methods to prevent any unexpected calls
    RequestDispatcher.handleFetchResponse = jest.fn().mockResolvedValue()
    RequestDispatcher.fireRequest = jest.fn()

    // Mock $ct object with default values to prevent undefined errors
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
  })

  describe('save campaign object', () => {
    beforeEach(() => {
      this.input = {
        foo: 'bar'
      }
    })
    test('should do nothing if localStorage is not supported', () => {
      mockStorage._isLocalStorageSupported.mockReturnValue(false)
      saveCampaignObject(this.input, mockStorage)
      expect(mockStorage.save).not.toHaveBeenCalled()
    })

    test('should save to localStorage when localStorage is supported', () => {
      mockStorage._isLocalStorageSupported.mockReturnValue(true)
      saveCampaignObject(this.input, mockStorage)
      expect(mockStorage.save).toHaveBeenCalledWith(CAMP_COOKIE_NAME, encodeURIComponent(JSON.stringify(this.input)))
    })
  })

  describe('get campaign object', () => {
    test('should return empty object if localStorage is not supported', () => {
      mockStorage._isLocalStorageSupported.mockReturnValue(false)
      const result = getCampaignObject(mockStorage)
      expect(result).toMatchObject({})
    })

    test('should return empty object if campaign object is not stored in localStorage', () => {
      mockStorage._isLocalStorageSupported.mockReturnValue(true)
      mockStorage.read.mockReturnValue(null)
      const result = getCampaignObject(mockStorage)
      expect(result).toMatchObject({})
    })

    test('should return campaing object stored in local storage', () => {
      const campObject = {
        camp: 'test'
      }
      mockStorage._isLocalStorageSupported.mockReturnValue(true)
      mockStorage.read.mockReturnValue(encodeURIComponent(JSON.stringify(campObject)))
      const result = getCampaignObject(mockStorage)
      expect(result).toMatchObject(campObject)
    })
  })

  describe('get campaign object for LC', () => {
    test('should return undefined if localStorage is not supported', () => {
      mockStorage._isLocalStorageSupported.mockReturnValue(false)
      const result = getCampaignObjForLc(mockStorage)
      expect(result).toBeUndefined()
    })

    test('should return object with empty values when campaign object is not saved to local storage', () => {
      mockStorage._isLocalStorageSupported.mockReturnValue(true)
      mockStorage.read.mockReturnValue(null)
      const result = getCampaignObjForLc(mockStorage)
      const expectedObj = {
        /* Webpopup */
        wfc: {},
        wsc: 0,
        woc: {},

        /* Web Native Display */
        wndfc: {},
        wndsc: 0,
        wndoc: {},

        /* Web Inbox */
        wimp: 0,
        witlc: []
      }
      expect(result).toMatchObject(expectedObj)
    })

    // TODO : Add test casse for setCampaignObjectForGuid

    // test('should return campaign object when value is present in localStorage', () => {
    //   const campObject = {
    //     global: {
    //       tc: 10,
    //       id1: 1,
    //       id2: 2,
    //       id3: 3
    //     },
    //     today: {
    //       tc: 5,
    //       id2: 1
    //     }
    //   }
    //   mockStorage._isLocalStorageSupported.mockReturnValue(true)
    //   mockStorage.read.mockReturnValue(encodeURIComponent(JSON.stringify(campObject)))
    //   getToday.mockReturnValue('today')
    //   const result = getCampaignObjForLc(mockStorage)
    //   const expectedObj = {
    //     wmp: 5,
    //     tlc: [
    //       ['id1', 0, 1],
    //       ['id2', 1, 2],
    //       ['id3', 0, 3]
    //     ]
    //   }
    //   console.log('result', result)
    //   console.log('expectedObj ', expectedObj)
    //   expect(result).toMatchObject(expectedObj)
    // })
  })

  describe('is profile valid', () => {
    beforeEach(() => {
      this.logger = {
        error: jest.fn()
      }

      convertToWZRKDate.mockReturnValue('converted_date')
    })

    test('should return false if profile is not an object', () => {
      const result = isProfileValid('some', { logger: this.logger })
      expect(result).toBeFalsy()
    })

    test('should delete null values from profileObj', () => {
      const input = {
        name: 'fooBar',
        key1: null
      }
      isProfileValid(input, { logger: this.logger })
      expect(input).toMatchObject({ name: 'fooBar' })
    })

    test('should delete Gender key and log error if value is not "M","F","O","U","male","female","others","unknown"', () => {
      const input = {
        name: 'fooBar',
        Gender: 'hello'
      }

      isProfileValid(input, { logger: this.logger })
      expect(input).toMatchObject({ name: 'fooBar' })
      expect(this.logger.error).toHaveBeenCalledWith(GENDER_ERROR)
    })

    test('should delete Employed key and log error if value is not "Y" or "N"', () => {
      const input = {
        name: 'fooBar',
        Employed: 'yes'
      }

      isProfileValid(input, { logger: this.logger })
      expect(input).toMatchObject({ name: 'fooBar' })
      expect(this.logger.error).toHaveBeenCalledWith(EMPLOYED_ERROR)
    })

    test('should delete Married key and log error if value is not "Y" or "N"', () => {
      const input = {
        name: 'fooBar',
        Married: 'yes'
      }

      isProfileValid(input, { logger: this.logger })
      expect(input).toMatchObject({ name: 'fooBar' })
      expect(this.logger.error).toHaveBeenCalledWith(MARRIED_ERROR)
    })

    test('should delete Education key and log error if value is not "School", "College" or "Graduate"', () => {
      const input = {
        name: 'fooBar',
        Education: 'MBA'
      }

      isProfileValid(input, { logger: this.logger })
      expect(input).toMatchObject({ name: 'fooBar' })
      expect(this.logger.error).toHaveBeenCalledWith(EDUCATION_ERROR)
    })

    test('should delete Age key and log error if value is not convertible to number', () => {
      const input = {
        name: 'fooBar',
        Age: 'twenty'
      }

      isProfileValid(input, { logger: this.logger })
      expect(input).toMatchObject({ name: 'fooBar' })
      expect(this.logger.error).toHaveBeenCalledWith(AGE_ERROR)
    })

    test('should delete DOB key and log error if value is not JS Date object or clevertap date format', () => {
      const input = {
        name: 'fooBar',
        DOB: '01-01-2020'
      }

      isProfileValid(input, { logger: this.logger })
      expect(input).toMatchObject({ name: 'fooBar' })
      expect(this.logger.error).toHaveBeenCalledWith(DOB_ERROR)
    })

    test('should delete Phone key and log error if value does not start with "+"', () => {
      const input = {
        name: 'fooBar',
        Phone: '1234567890'
      }

      isProfileValid(input, { logger: this.logger })
      expect(input).toMatchObject({ name: 'fooBar' })
      expect(this.logger.error).toHaveBeenCalledWith(PHONE_FORMAT_ERROR + '. Removed.')
    })

    test('should delete Phone key and log error if value is not convertible to number', () => {
      const input = {
        name: 'fooBar',
        Phone: '+oneTwoThree'
      }

      isProfileValid(input, { logger: this.logger })
      expect(input).toMatchObject({ name: 'fooBar' })
      expect(this.logger.error).toHaveBeenCalledWith(PHONE_FORMAT_ERROR + '. Removed.')
    })

    test('should return true if all values are valid and convert date to clevertap format', () => {
      const input = {
        name: 'fooBar',
        Gender: 'M',
        Employed: 'N',
        Married: 'N',
        Education: 'School',
        Age: '20',
        DOB: new Date('2020-01-01T00:00:00.000Z'),
        Phone: '+1234567890',
        PurchaseDate: new Date('2020-01-01T00:00:00.000Z')
      }

      const expectedObject = {
        name: 'fooBar',
        Gender: 'M',
        Employed: 'N',
        Married: 'N',
        Education: 'School',
        Age: 20,
        DOB: 'converted_date',
        Phone: 1234567890,
        PurchaseDate: 'converted_date'
      }

      const result = isProfileValid(input, { logger: this.logger })
      expect(result).toBeTruthy()
      expect(input).toMatchObject(expectedObject)
    })
  })

  describe('process FB user', () => {
    beforeEach(() => {
      setDate.mockImplementation(date => date)
    })

    test('should add "Name" to profile data', () => {
      const input = {
        name: 'user'
      }
      const result = processFBUserObj(input)
      expect(result).toMatchObject({ Name: 'user' })
    })

    test('should add FBID if user id exists', () => {
      const input = {
        name: 'user',
        id: 123
      }

      const result = processFBUserObj(input)
      expect(result).toMatchObject({
        Name: 'user',
        FBID: '123'
      })
    })

    test('should add Gender as "M" when user gender value is "male"', () => {
      const input = {
        name: 'user',
        gender: 'male'
      }

      const result = processFBUserObj(input)
      expect(result).toMatchObject({
        Name: 'user',
        Gender: 'M'
      })
    })

    test('should add Gender as "F" when user gender value is "female"', () => {
      const input = {
        name: 'user',
        gender: 'female'
      }

      const result = processFBUserObj(input)
      expect(result).toMatchObject({
        Name: 'user',
        Gender: 'F'
      })
    })

    test('should add Married as "N" when `relationship_status` is not Married', () => {
      const input = {
        name: 'user',
        relationship_status: 'Single'
      }

      const result = processFBUserObj(input)
      expect(result).toMatchObject({
        Name: 'user',
        Married: 'N'
      })
    })

    test('should add Married as "Y" when `relationship_status` is Married', () => {
      const input = {
        name: 'user',
        relationship_status: 'Married'
      }

      const result = processFBUserObj(input)
      expect(result).toMatchObject({
        Name: 'user',
        Married: 'Y'
      })
    })

    test('should set Education as "Graduate" if user has max education type set to "Graduate School"', () => {
      const input = {
        name: 'user',
        education: [
          { type: 'High School' },
          { type: 'College' },
          { type: 'Graduate School' }
        ]
      }

      const result = processFBUserObj(input)
      expect(result).toMatchObject({
        Name: 'user',
        Education: 'Graduate'
      })
    })

    test('should set Education as "College" if user has max education type set to "College"', () => {
      const input = {
        name: 'user',
        education: [
          { type: 'High School' },
          { type: 'College' },
          { type: null }
        ]
      }

      const result = processFBUserObj(input)
      expect(result).toMatchObject({
        Name: 'user',
        Education: 'College'
      })
    })

    test('should set Education as "School" if user has max education type set to "High School"', () => {
      const input = {
        name: 'user',
        education: [
          { type: 'High School' },
          { type: 'Junior School' }
        ]
      }

      const result = processFBUserObj(input)
      expect(result).toMatchObject({
        Name: 'user',
        Education: 'School'
      })
    })

    test('should add Employed as "Y" if user has work array added', () => {
      const input = {
        name: 'user',
        work: [
          { name: 'CleverTap' }
        ]
      }

      const result = processFBUserObj(input)
      expect(result).toMatchObject({
        Name: 'user',
        Employed: 'Y'
      })
    })

    test('should add Email if user has email value', () => {
      const input = {
        name: 'user',
        email: 'user@example.com'
      }

      const result = processFBUserObj(input)
      expect(result).toMatchObject({
        Name: 'user',
        Email: 'user@example.com'
      })
    })

    test('should set DOB if user has birthday added', () => {
      const input = {
        name: 'user',
        birthday: '01/01/2020'
      }

      const result = processFBUserObj(input)
      expect(result).toMatchObject({
        Name: 'user',
        DOB: '20200101'
      })
    })
  })

  describe('process GPlus usrs', () => {
    beforeEach(() => {
      this.mockLogger = {
        logger: {
          debug: jest.fn()
        }
      }

      setDate.mockImplementation(date => date)
    })

    test('should return empty object when user is empty', () => {
      const input = {}
      const result = processGPlusUserObj(input, this.mockLogger)
      expect(result).toMatchObject({})
    })

    test('should add Name when user has displayName', () => {
      const input = {
        displayName: 'user'
      }

      const result = processGPlusUserObj(input, this.mockLogger)
      expect(result).toMatchObject({
        Name: 'user'
      })
    })

    test('should add GPID when user id is present', () => {
      const input = {
        id: '123'
      }

      const result = processGPlusUserObj(input, this.mockLogger)
      expect(result).toMatchObject({
        GPID: '123'
      })
    })

    test('should add Gender as "M" when user has gender == "male"', () => {
      const input = {
        gender: 'male'
      }

      const result = processGPlusUserObj(input, this.mockLogger)
      expect(result).toMatchObject({
        Gender: 'M'
      })
    })

    test('should add Gender as "F" when user has gender == "female"', () => {
      const input = {
        gender: 'female'
      }

      const result = processGPlusUserObj(input, this.mockLogger)
      expect(result).toMatchObject({
        Gender: 'F'
      })
    })

    test('should add Gender as "O" when user has gender == "other"', () => {
      const input = {
        gender: 'other'
      }

      const result = processGPlusUserObj(input, this.mockLogger)
      expect(result).toMatchObject({
        Gender: 'O'
      })
    })

    test('should add Photo when user has image', () => {
      const input = {
        image: {
          isDefault: false,
          url: 'http://image/url?sz=200'
        }
      }

      const result = processGPlusUserObj(input, this.mockLogger)
      expect(result).toMatchObject({
        Photo: 'http://image/url'
      })
    })

    test('should add Eamil when user has email for type account', () => {
      const input = {
        emails: [
          {
            type: 'account',
            value: 'user@example.com'
          },
          {
            type: 'guest',
            value: 'guest@example.com'
          }
        ]
      }

      const result = processGPlusUserObj(input, this.mockLogger)
      expect(result).toMatchObject({
        Email: 'user@example.com'
      })
    })

    test('should add Employed as "N" when organizations array is empty', () => {
      const input = {
        organizations: []
      }

      const result = processGPlusUserObj(input, this.mockLogger)
      expect(result).toMatchObject({
        Employed: 'N'
      })
    })

    test('should add Employed as "Y" when organizations array has type work', () => {
      const input = {
        organizations: [
          { type: 'work' }
        ]
      }

      const result = processGPlusUserObj(input, this.mockLogger)
      expect(result).toMatchObject({
        Employed: 'Y'
      })
    })

    test('should set DOB when birthday is present', () => {
      const input = {
        birthday: '2020-01-01'
      }

      const result = processGPlusUserObj(input, this.mockLogger)
      expect(result).toMatchObject({
        DOB: '20200101'
      })
    })

    test('should add Married as "N" when relationshipStatus is not married', () => {
      const input = {
        relationshipStatus: 'single'
      }

      const result = processGPlusUserObj(input, this.mockLogger)
      expect(result).toMatchObject({
        Married: 'N'
      })
    })

    test('should add Married as "Y" when relationshipStatus is married', () => {
      const input = {
        relationshipStatus: 'married'
      }

      const result = processGPlusUserObj(input, this.mockLogger)
      expect(result).toMatchObject({
        Married: 'Y'
      })
    })
  })

  describe('add to local profile map', () => {
    test('should do nothing when localStorage is not supported', () => {
      mockStorage._isLocalStorageSupported.mockReturnValue(false)
      const profileObj = {}
      addToLocalProfileMap(profileObj, false, mockInstanceManager)
      expect(mockStorage.saveToLSorCookie).not.toHaveBeenCalled()
    })

    describe('supports localStorage', () => {
      beforeEach(() => {
        mockStorage._isLocalStorageSupported.mockReturnValue(true)
        $ct.globalProfileMap = null
      })

      test('should add profileObject to globalProfileMap and save to LS or cookie', () => {
        const profileObject = {
          id1: 'value 1',
          id2: 'value 2'
        }
        mockStorage.readFromLSorCookie.mockReturnValue(null)

        addToLocalProfileMap(profileObject, false, mockInstanceManager)
        expect($ct.globalProfileMap).toMatchObject(profileObject)
        expect(mockStorage.saveToLSorCookie).toHaveBeenCalledWith(PR_COOKIE, expect.objectContaining(profileObject))
      })

      test('should not override existing values in map when override flag is false', () => {
        const lsProfileMap = {
          id1: 'value 1',
          id2: 'value 2',
          id3: 'value 3'
        }
        const profileObj = {
          id1: 'updated value 1',
          id4: 'value 4',
          _custom: {
            id2: 'updated value 2',
            id5: 'value 5'
          }
        }

        mockStorage.readFromLSorCookie.mockReturnValue(lsProfileMap)
        addToLocalProfileMap(profileObj, false, mockInstanceManager)

        const expectedObj = {
          id1: 'value 1',
          id2: 'value 2',
          id3: 'value 3',
          id4: 'value 4',
          id5: 'value 5'
        }
        expect($ct.globalProfileMap).toMatchObject(expectedObj)
        expect(mockStorage.saveToLSorCookie).toHaveBeenCalledWith(PR_COOKIE, expect.objectContaining(expectedObj))
      })

      test('should override existing values in map when override flag is true', () => {
        $ct.globalProfileMap = {
          id1: 'value 1',
          id2: 'value 2',
          id3: 'value 3',
          _custom: {
            foo: 'bar'
          }
        }
        const profileObj = {
          id1: 'updated value 1',
          id4: 'value 4',
          _custom: {
            id2: 'updated value 2',
            id5: 'value 5'
          }
        }

        addToLocalProfileMap(profileObj, true, mockInstanceManager)

        const expectedObj = {
          id1: 'updated value 1',
          id2: 'updated value 2',
          id3: 'value 3',
          id4: 'value 4',
          id5: 'value 5'
        }
        expect($ct.globalProfileMap).toMatchObject(expectedObj)
        expect(mockStorage.saveToLSorCookie).toHaveBeenCalledWith(PR_COOKIE, expect.objectContaining(expectedObj))
      })
    })
  })

  describe('closeIframe', () => {
    beforeEach(() => {
      $ct.campaignDivMap = {}
    })

    test('should add campaign to DND list when localStorage is supported', () => {
      mockStorage._isLocalStorageSupported.mockReturnValue(true)
      mockStorage.read.mockReturnValue(encodeURIComponent(JSON.stringify({})))
      $ct.campaignDivMap.camp1 = 'wizParDiv0'
      document.body.innerHTML = '<div id="wizParDiv0"></div>'

      closeIframe('camp1', null, 'session1', undefined, mockStorage)

      expect(mockStorage.save).toHaveBeenCalled()
      expect($ct.campaignDivMap.camp1).toBeUndefined()
    })

    test('should remove popup div from DOM', () => {
      mockStorage._isLocalStorageSupported.mockReturnValue(false)
      $ct.campaignDivMap.camp1 = 'wizParDiv0'
      document.body.innerHTML = '<div id="wizParDiv0"></div>'

      closeIframe('camp1', null, null, undefined, mockStorage)

      expect(document.getElementById('wizParDiv0')).toBeNull()
      expect($ct.campaignDivMap.camp1).toBeUndefined()
    })

    test('should remove opacity overlay for intentPreview', () => {
      mockStorage._isLocalStorageSupported.mockReturnValue(false)
      $ct.campaignDivMap.camp1 = 'intentPreview'
      document.body.innerHTML = '<div id="intentPreview"></div><div id="intentOpacityDiv"></div>'

      closeIframe('camp1', null, null, undefined, mockStorage)

      expect(document.getElementById('intentPreview')).toBeNull()
      expect(document.getElementById('intentOpacityDiv')).toBeNull()
      expect($ct.campaignDivMap.camp1).toBeUndefined()
    })

    test('should not throw when popup was already removed from DOM (stale campaignDivMap)', () => {
      mockStorage._isLocalStorageSupported.mockReturnValue(false)
      $ct.campaignDivMap.camp1 = 'wizParDiv0'
      document.body.innerHTML = ''

      expect(() => closeIframe('camp1', null, null, undefined, mockStorage)).not.toThrow()
      expect($ct.campaignDivMap.camp1).toBeUndefined()
    })
  })

  describe('dismissActiveCampaigns', () => {
    beforeEach(() => {
      $ct.campaignDivMap = {}
      document.body.innerHTML = ''
    })

    test('should do nothing when campaignDivMap is null', () => {
      $ct.campaignDivMap = null
      dismissActiveCampaigns()
      // Should not throw
    })

    test('should do nothing when campaignDivMap is empty', () => {
      dismissActiveCampaigns()
      expect(Object.keys($ct.campaignDivMap)).toHaveLength(0)
    })

    test('should remove a single popup from DOM', () => {
      $ct.campaignDivMap.camp1 = 'wizParDiv0'
      document.body.innerHTML = '<div id="wizParDiv0"></div>'

      dismissActiveCampaigns()

      expect(document.getElementById('wizParDiv0')).toBeNull()
      expect($ct.campaignDivMap.camp1).toBe('wizParDiv0')
    })

    test('should remove multiple popups from DOM', () => {
      $ct.campaignDivMap.camp1 = 'wizParDiv0'
      $ct.campaignDivMap.camp2 = 'wizParDiv2'
      document.body.innerHTML = '<div id="wizParDiv0"></div><div id="wizParDiv2"></div>'

      dismissActiveCampaigns()

      expect(document.getElementById('wizParDiv0')).toBeNull()
      expect(document.getElementById('wizParDiv2')).toBeNull()
      expect($ct.campaignDivMap.camp1).toBe('wizParDiv0')
      expect($ct.campaignDivMap.camp2).toBe('wizParDiv2')
      expect(Object.keys($ct.campaignDivMap)).toHaveLength(2)
    })

    test('should not dismiss exit-intent (intentPreview) popups', () => {
      $ct.campaignDivMap.camp1 = 'intentPreview'
      document.body.innerHTML = '<div id="intentPreview"></div><div id="intentOpacityDiv"></div>'

      dismissActiveCampaigns()

      expect(document.getElementById('intentPreview')).not.toBeNull()
      expect(document.getElementById('intentOpacityDiv')).not.toBeNull()
      expect($ct.campaignDivMap.camp1).toBe('intentPreview')
    })

    test('should remove wizParDiv0 popup and its opacity overlay', () => {
      $ct.campaignDivMap.camp1 = 'wizParDiv0'
      document.body.innerHTML = '<div id="wizParDiv0"></div><div id="intentOpacityDiv0"></div>'

      dismissActiveCampaigns()

      expect(document.getElementById('wizParDiv0')).toBeNull()
      expect(document.getElementById('intentOpacityDiv0')).toBeNull()
    })

    test('should remove wizParDiv2 popup and its opacity overlay', () => {
      $ct.campaignDivMap.camp1 = 'wizParDiv2'
      document.body.innerHTML = '<div id="wizParDiv2"></div><div id="intentOpacityDiv2"></div>'

      dismissActiveCampaigns()

      expect(document.getElementById('wizParDiv2')).toBeNull()
      expect(document.getElementById('intentOpacityDiv2')).toBeNull()
    })

    test('should not dismiss interstitial (wizParDiv1) popups', () => {
      $ct.campaignDivMap.camp1 = 'wizParDiv1'
      document.body.innerHTML = '<div id="wizParDiv1"></div><div id="intentOpacityDiv1"></div>'

      dismissActiveCampaigns()

      expect(document.getElementById('wizParDiv1')).not.toBeNull()
      expect(document.getElementById('intentOpacityDiv1')).not.toBeNull()
      expect($ct.campaignDivMap.camp1).toBe('wizParDiv1')
    })

    test('should remove wzrkImageOnlyDiv even when not in campaignDivMap', () => {
      $ct.campaignDivMap = {}
      document.body.innerHTML = '<div id="wzrkImageOnlyDiv"></div>'

      dismissActiveCampaigns()

      expect(document.getElementById('wzrkImageOnlyDiv')).toBeNull()
    })

    test('should NOT add campaigns to DND list', () => {
      mockStorage._isLocalStorageSupported.mockReturnValue(true)
      $ct.campaignDivMap.camp1 = 'wizParDiv0'
      document.body.innerHTML = '<div id="wizParDiv0"></div>'

      dismissActiveCampaigns()

      expect(mockStorage.save).not.toHaveBeenCalled()
    })

    test('should handle gracefully when popup div is already removed from DOM', () => {
      $ct.campaignDivMap.camp1 = 'wizParDiv0'
      // No matching DOM element
      document.body.innerHTML = ''

      dismissActiveCampaigns()

      expect($ct.campaignDivMap.camp1).toBe('wizParDiv0')
    })

    test('should not modify campaignDivMap (so campaign can render again on URL match)', () => {
      $ct.campaignDivMap.camp1 = 'wizParDiv0'
      $ct.campaignDivMap.camp2 = 'intentPreview'
      $ct.campaignDivMap.camp3 = 'wizParDiv2'
      $ct.campaignDivMap.camp4 = 'wzrkImageOnlyDiv'
      document.body.innerHTML =
        '<div id="wizParDiv0"></div><div id="intentPreview"></div><div id="wizParDiv2"></div><div id="wzrkImageOnlyDiv"></div>'

      dismissActiveCampaigns()

      expect($ct.campaignDivMap.camp1).toBe('wizParDiv0')
      expect($ct.campaignDivMap.camp2).toBe('intentPreview')
      expect($ct.campaignDivMap.camp3).toBe('wizParDiv2')
      expect($ct.campaignDivMap.camp4).toBe('wzrkImageOnlyDiv')
      expect(Object.keys($ct.campaignDivMap)).toHaveLength(4)
    })
  })

  describe('arp fills a missing j', () => {
    const ID_19275 = 'ZmNgfAc='
    const OTHER_ID = 'ZmNgfAQ='

    const seed = (value) => {
      mockStorage._isLocalStorageSupported.mockReturnValue(true)
      mockStorage.readFromLSorCookie.mockImplementation(() => ({ ...value }))
    }

    test('fills only j when the stored i matches the response i', () => {
      seed({ i_n: ID_19275, j_n: ARP_ENCODED_ZERO_ID, k_n: 'k' })

      arp({ i_n: ID_19275, j_n: ID_19275, k_n: 'other' }, mockStorage, $ct)

      expect(mockStorage.saveToLSorCookie).toHaveBeenCalledWith(ARP_COOKIE, { i_n: ID_19275, j_n: ID_19275, k_n: 'k' })
    })

    test('fills keys that carry an account suffix', () => {
      seed({ i_nX: ID_19275, j_nX: ARP_ENCODED_ZERO_ID })

      arp({ i_nX: ID_19275, j_nX: ID_19275 }, mockStorage, $ct)

      expect(mockStorage.saveToLSorCookie).toHaveBeenCalledWith(ARP_COOKIE, { i_nX: ID_19275, j_nX: ID_19275 })
    })

    test.each([
      ['the response i differs', { i_n: ID_19275, j_n: ARP_ENCODED_ZERO_ID }, { i_n: OTHER_ID, j_n: OTHER_ID }],
      ['the stored i is zero', { i_n: ARP_ENCODED_ZERO_ID, j_n: ARP_ENCODED_ZERO_ID }, { i_n: ARP_ENCODED_ZERO_ID, j_n: ID_19275 }],
      ['the stored j is already non-zero', { i_n: ID_19275, j_n: OTHER_ID }, { i_n: ID_19275, j_n: ID_19275 }],
      ['the response j is the -1 delete sentinel', { i_n: ID_19275, j_n: ARP_ENCODED_ZERO_ID }, { i_n: ID_19275, j_n: -1 }]
    ])('skips when %s', (_name, seeded, response) => {
      seed(seeded)

      arp(response, mockStorage, $ct)

      expect(mockStorage.saveToLSorCookie).not.toHaveBeenCalled()
    })

    test('skips when another tab has stored a different user since this tab cached the ARP', () => {
      mockStorage._isLocalStorageSupported.mockReturnValue(true)
      mockStorage.readFromLSorCookie.mockImplementation((property, { skipCache } = {}) => (skipCache
        ? { i_n: OTHER_ID, j_n: ARP_ENCODED_ZERO_ID }
        : { i_n: ID_19275, j_n: ARP_ENCODED_ZERO_ID }))

      arp({ i_n: ID_19275, j_n: ID_19275 }, mockStorage, $ct)

      expect(mockStorage.saveToLSorCookie).not.toHaveBeenCalled()
    })
  })
})
