import {
  GCOOKIE_NAME,
  META_COOKIE,
  KCOOKIE_NAME,
  LCOOKIE_NAME,
  ISOLATE_COOKIE,
  SCOOKIE_PREFIX
} from './constants'
import { getNow } from './datetime'
import { isOtherBackupEvent, pruneBackupMap } from './backupQueue'

export default class InstanceStorageManager {
  /**
   * @param {string} accountId - The CleverTap account ID (may be null for the default
   *   instance until init() supplies it, see setAccountId)
   * @param {boolean} isDefault - Whether this is the default instance
   * @param {object} encryption - The per-instance Encryption object
   */
  constructor (accountId, isDefault, encryption) {
    this.accountId = accountId
    this.isDefault = isDefault
    this.encryption = encryption

    // Per-instance global cache (not shared across instances)
    this.globalCache = { gcookie: null, REQ_N: 0, RESP_N: 0 }

    // While a storage migration is pending/in progress, reads fall back to the
    // older key names when the `{key}:{accountId}` key is missing:
    // `{accountId}:{key}` (v3.2.0 - v3.2.1) and, for the default account, the bare key.
    this._legacyFallback = false
    this._prefixedFallback = false

    // Keys whose last cookie write was dropped: storage is behind, so the cache holds the latest value
    this._unsavedKeys = {}
    // Backed-up events whose write was dropped: only this tab has them, until WZRK_L saves again
    this._unsavedEventKeys = {}
  }

  /**
   * Binds this storage to an account. The default instance can be created before
   * its account ID is known (npm flow), so the prefix is only available after init().
   * Every account, default or not, stores keys as `{key}:{accountId}`.
   */
  setAccountId (accountId) {
    if (accountId) {
      this.accountId = accountId
    }
  }

  /**
   * Enables/disables reading the legacy bare key when the scoped one is missing.
   * Only enabled while a storage migration for this account is pending.
   */
  setLegacyFallback (enabled) {
    this._legacyFallback = enabled
  }

  /**
   * Enables/disables reading the v3.2.x `{accountId}:{key}` key when the scoped one is missing.
   * Only enabled while a storage migration for this account is pending.
   */
  setPrefixedFallback (enabled) {
    this._prefixedFallback = enabled
  }

  /**
   * Returns the account scoped key for storage: `{key}:{accountId}`.
   * The SDK name stays first so that allow-lists matching `WZRK_*` keep working.
   * Applies to the default instance as well, so that no two accounts share a key.
   */
  _scopedKey (key) {
    return key + ':' + this.accountId
  }

  /**
   * The key format written by v3.2.0 - v3.2.1: `{accountId}:{key}`.
   */
  _prefixedKey (key) {
    return this.accountId + ':' + key
  }

  _hasAccount () {
    return !!this.accountId
  }

  _legacySessionCookieName () {
    return SCOOKIE_PREFIX + '_' + this.accountId
  }

  // ---------------------------------------------------------------
  // localStorage helpers
  // ---------------------------------------------------------------

  save (key, value) {
    if (!key || !value || !this._hasAccount()) {
      return false
    }
    const scoped = this._scopedKey(key)
    if (this._isLocalStorageSupported()) {
      if (this.encryption.shouldEncrypt(key)) {
        localStorage.setItem(scoped, this.encryption.encrypt(value))
        return true
      }
      localStorage.setItem(scoped, typeof value === 'string' ? value : JSON.stringify(value))
      return true
    }
  }

  read (key) {
    if (!key) {
      return false
    }
    if (!this._hasAccount()) {
      return null
    }
    let data = null
    if (this._isLocalStorageSupported()) {
      data = localStorage.getItem(this._scopedKey(key))
      if (data == null && this._prefixedFallback) {
        data = localStorage.getItem(this._prefixedKey(key))
      }
      if (data == null && this._legacyFallback) {
        data = localStorage.getItem(key)
      }
    }
    if (data != null) {
      try {
        if (this.encryption.shouldDecrypt(key)) {
          data = this.encryption.decrypt(data)
        }
        data = JSON.parse(data)
      } catch (e) {}
    }
    return data
  }

  remove (key) {
    if (!key) {
      return false
    }
    // Clear from in-memory cache so readFromLSorCookie doesn't return stale data
    delete this.globalCache[key]
    delete this._unsavedKeys[key]
    if (key === LCOOKIE_NAME) {
      this._unsavedEventKeys = {}
    }
    if (!this._hasAccount()) {
      return false
    }
    if (this._isLocalStorageSupported()) {
      localStorage.removeItem(this._scopedKey(key))
      if (this._prefixedFallback) {
        localStorage.removeItem(this._prefixedKey(key))
      }
      if (this._legacyFallback) {
        localStorage.removeItem(key)
      }
      return true
    }
  }

  // ---------------------------------------------------------------
  // Cookie helpers
  // ---------------------------------------------------------------

  removeCookie (name, domain) {
    if (!this._hasAccount()) {
      return
    }
    const expire = (storedName) => {
      let cookieStr = storedName + '=; expires=Thu, 01 Jan 1970 00:00:01 GMT;'
      if (domain) {
        cookieStr = cookieStr + ' domain=' + domain + '; path=/'
      }
      document.cookie = cookieStr
    }
    expire(this._scopedKey(name))
    if (this._prefixedFallback) {
      expire(this._prefixedKey(name))
    }
    // previous SDK stored the session as WZRK_S_{accountId}
    if (name === SCOOKIE_PREFIX) {
      expire(this._legacySessionCookieName())
    }
  }

  createCookie (name, value, seconds, domain) {
    if (!this._hasAccount()) {
      return
    }
    const scoped = this._scopedKey(name)
    let expires = ''
    let domainStr = ''
    if (seconds) {
      const date = new Date()
      date.setTime(date.getTime() + (seconds * 1000))
      expires = '; expires=' + date.toGMTString()
    }

    if (domain) {
      domainStr = '; domain=' + domain
    }

    value = encodeURIComponent(value)

    document.cookie = scoped + '=' + value + expires + domainStr + '; path=/'
  }

  readCookie (name) {
    if (!this._hasAccount()) {
      return null
    }
    let value = InstanceStorageManager._readRawCookie(this._scopedKey(name))
    if (value === null && this._prefixedFallback) {
      value = InstanceStorageManager._readRawCookie(this._prefixedKey(name))
    }
    if (value === null && this._legacyFallback) {
      value = InstanceStorageManager._readRawCookie(name)
    }
    if (value === null && name === SCOOKIE_PREFIX) {
      value = InstanceStorageManager._readRawCookie(this._legacySessionCookieName())
    }
    return value
  }

  /**
   * Reads a cookie by its exact (already scoped, or legacy) name.
   */
  static _readRawCookie (fullName) {
    const nameEQ = fullName + '='
    const ca = document.cookie.split(';')
    for (let idx = 0; idx < ca.length; idx++) {
      let c = ca[idx]
      while (c.charAt(0) === ' ') {
        c = c.substring(1, c.length)
      }
      // eslint-disable-next-line eqeqeq
      if (c.indexOf(nameEQ) == 0) {
        try {
          return decodeURIComponent(c.substring(nameEQ.length, c.length))
        } catch (e) {
          return null
        }
      }
    }
    return null
  }

  // ---------------------------------------------------------------
  // Composite LS / Cookie helpers
  // ---------------------------------------------------------------

  saveToLSorCookie (property, value) {
    if (value == null || !this._hasAccount()) {
      return false
    }
    try {
      let saved = true
      if (this._isLocalStorageSupported()) {
        this.save(property, encodeURIComponent(JSON.stringify(value)))
      } else {
        const cookieValue = property === GCOOKIE_NAME
          ? encodeURIComponent(value)
          : encodeURIComponent(JSON.stringify(value))
        this.createCookie(property, cookieValue, 0, window.location.hostname)
        // Browsers silently drop oversized (>4KB) or blocked cookies; read back to detect it
        saved = InstanceStorageManager._readRawCookie(this._scopedKey(property)) === cookieValue
      }
      // Cache even when the cookie write failed: with no LS and no cookies it is the only store
      this.globalCache[property] = value
      if (saved) {
        delete this._unsavedKeys[property]
        if (property === LCOOKIE_NAME) {
          this._unsavedEventKeys = {}
        }
      } else {
        this._unsavedKeys[property] = true
      }
      return saved
    } catch (e) {
      return false
    }
  }

  // skipCache reads storage even when cached, e.g. when another tab may have written it.
  // storageOnly also skips the cache, ignores a value this tab couldn't save and leaves the cache as it is: for checks
  // against what other tabs can see, which never saw that value.
  readFromLSorCookie (property, { skipCache = false, storageOnly = false } = {}) {
    let data
    if (!this._hasAccount()) {
      return undefined
    }
    // skipCache can't help when storage missed the last write: it would return an older value or nothing
    if (!storageOnly && (!skipCache || this._unsavedKeys[property]) && this.globalCache.hasOwnProperty(property)) {
      return this.globalCache[property]
    }
    if (this._isLocalStorageSupported()) {
      data = this.read(property)
    } else {
      data = this.readCookie(property)
    }

    if (data !== null && data !== undefined && !(typeof data.trim === 'function' && data.trim() === '')) {
      let value
      try {
        value = JSON.parse(decodeURIComponent(data))
      } catch (err) {
        value = decodeURIComponent(data)
      }
      // Don't replace a map this tab couldn't save with the older copy in storage
      if (!storageOnly || !this._unsavedKeys[property]) {
        this.globalCache[property] = value
      }
      return value
    }
  }

  // ---------------------------------------------------------------
  // Broad-domain cookie
  // ---------------------------------------------------------------

  /**
   * Creates a cookie scoped to the broadest possible domain.
   *
   * Because the static StorageManager reads/writes $ct.broadDomain, this
   * instance method instead accepts a `broadDomain` parameter (the current
   * known broad domain from the instance's state) and **returns** the
   * discovered broadDomain so the caller can persist it back into state.
   *
   * @param {string} name
   * @param {string} value
   * @param {number} seconds
   * @param {string} domain
   * @param {string|null} broadDomain - current known broad domain (from instance state)
   * @param {number|null} domainSpecification - if set, use this many levels of the hostname
   * @returns {string|null} the discovered broadDomain (caller should store it)
   */
  createBroadCookie (name, value, seconds, domain, domainSpecification = null) {
    let broadDomain = this._broadDomain || null
    if (domainSpecification) {
      const hostnameParts = window.location.hostname.split('.')
      const level = domainSpecification
      let calculatedDomain = ''
      if (level <= hostnameParts.length) {
        const domainParts = hostnameParts.slice(-level)
        calculatedDomain = '.' + domainParts.join('.')
      } else {
        calculatedDomain = '.' + window.location.hostname
      }
      let cookieValue = value
      if (name === GCOOKIE_NAME && this.readCookie(name)) {
        // remove duplicate cookies if they exist
        // removing .bank.in because it is a protected domain
        cookieValue = this.readCookie(name)
        this.removeCookie(name, broadDomain)
        this.removeCookie(name, calculatedDomain)
        this.removeCookie(name, '.bank.in')
      }
      this.createCookie(name, cookieValue, seconds, calculatedDomain)
      return broadDomain
    }

    /* ---------------------------------------------------------------
     * Sub-domain isolation: when the global flag is set, skip the
     * broad-domain logic and write a cookie scoped to the current
     * host only.  Also remove any legacy broad-domain copy so that
     * the host-level cookie has precedence.
     * ------------------------------------------------------------- */
    const isolate = !!this.readFromLSorCookie(ISOLATE_COOKIE)
    if (isolate) {
      // remove any legacy broad-domain cookie
      if (broadDomain) {
        this.removeCookie(name, broadDomain)
      }

      // write host-scoped cookie and stop
      this.createCookie(name, value, seconds, domain)
      return broadDomain
    }

    // sets cookie on the base domain. e.g. if domain is baz.foo.bar.com, set cookie on ".bar.com"
    if (domain) {
      if (broadDomain == null) {
        // discover the broadest domain the cookie can be set on
        const domainParts = domain.split('.')
        let testBroadDomain = ''
        for (let idx = domainParts.length - 1; idx >= 0; idx--) {
          if (idx === 0) {
            testBroadDomain = domainParts[idx] + testBroadDomain
          } else {
            testBroadDomain = '.' + domainParts[idx] + testBroadDomain
          }

          // only needed if the cookie already exists and needs to be updated
          if (this.readCookie(name)) {
            var testCookieName = 'test_' + name + idx
            this.createCookie(testCookieName, value, 10, testBroadDomain)
            if (!this.readCookie(testCookieName)) {
              continue
            } else {
              this.removeCookie(testCookieName, testBroadDomain)
            }
          }

          this.createCookie(name, value, seconds, testBroadDomain)
          const tempCookie = this.readCookie(name)
          // eslint-disable-next-line eqeqeq
          if (tempCookie == value) {
            broadDomain = testBroadDomain
            this._broadDomain = broadDomain
            break
          }
        }
      } else {
        this.createCookie(name, value, seconds, broadDomain)
      }
    } else {
      this.createCookie(name, value, seconds, domain)
    }

    return broadDomain
  }

  // ---------------------------------------------------------------
  // Meta-property helpers
  // ---------------------------------------------------------------

  getMetaProp (property) {
    const metaObj = this.readFromLSorCookie(META_COOKIE)
    if (metaObj != null) {
      return metaObj[property]
    }
  }

  setMetaProp (property, value) {
    if (this._isLocalStorageSupported()) {
      let wzrkMetaObj = this.readFromLSorCookie(META_COOKIE)
      if (wzrkMetaObj == null) {
        wzrkMetaObj = {}
      }
      if (value === undefined) {
        delete wzrkMetaObj[property]
      } else {
        wzrkMetaObj[property] = value
      }
      this.saveToLSorCookie(META_COOKIE, wzrkMetaObj)
    }
  }

  getAndClearMetaProp (property) {
    const value = this.getMetaProp(property)
    this.setMetaProp(property, undefined)
    return value
  }

  // ---------------------------------------------------------------
  // K-cookie helper
  // ---------------------------------------------------------------

  setInstantDeleteFlagInK () {
    let k = this.readFromLSorCookie(KCOOKIE_NAME)
    if (k == null) {
      k = {}
    }
    k.flag = true
    this.saveToLSorCookie(KCOOKIE_NAME, k)
  }

  // ---------------------------------------------------------------
  // Event backup / restore
  // ---------------------------------------------------------------

  /**
   * @param {object} event - the first argument, unpacked into the fields below
   * @param {string} event.data - the request URL
   * @param {number} event.reqNo
   * @param {string} [event.eventKey]
   * @param {boolean} [event.isOptIn]
   * @param {string} [event.optInUser] - for an opt-in request, the user who opted in (see getOptInUser)
   * @param {boolean} [event.isOUL] - a login request; stored on the entry so every tab reads it with the entry
   * @param {object} logger
   */
  backupEvent ({ data, reqNo, eventKey, isOptIn = false, optInUser, isOUL = false }, logger) {
    const backupArr = this._readBackupMapForWrite() || {}
    const entry = { q: data, ts: getNow(), eid: eventKey }
    if (isOUL) {
      entry.oul = true
    }
    if (isOptIn) {
      entry.isOptIn = true
      // Replay only bypasses opt-out for this same user (only opt-in entries carry it)
      if (optInUser) {
        entry.og = optInUser
      }
    }
    backupArr[reqNo] = entry
    pruneBackupMap(backupArr, logger)
    const saved = this.saveToLSorCookie(LCOOKIE_NAME, backupArr)
    logger.debug(`stored in ${LCOOKIE_NAME} reqNo : ${reqNo} -> ${data}`)
    if (!saved && eventKey) {
      this._unsavedEventKeys[eventKey] = true
    }
    return saved && typeof backupArr[reqNo] !== 'undefined'
  }

  // An event whose backup write was dropped: no other tab can have seen or acknowledged it
  isUnsavedEvent (eventKey) {
    return !!eventKey && this._unsavedEventKeys[eventKey] === true
  }

  // The backup map to change and save. After a dropped write the cached map also holds events other tabs
  // may have acknowledged and removed since, so start from storage and carry over only this tab's unsaved
  // events. A slot another tab has since filled keeps that tab's event.
  _readBackupMapForWrite () {
    if (!this._unsavedKeys[LCOOKIE_NAME]) {
      return this.readFromLSorCookie(LCOOKIE_NAME, { skipCache: true })
    }
    const stored = this.readFromLSorCookie(LCOOKIE_NAME, { storageOnly: true })
    const backupMap = stored && typeof stored === 'object' ? { ...stored } : {}
    const cached = this.globalCache[LCOOKIE_NAME] || {}
    Object.keys(cached).forEach((rn) => {
      const entry = cached[rn]
      if (entry && this.isUnsavedEvent(entry.eid) && typeof backupMap[rn] === 'undefined') {
        backupMap[rn] = entry
      }
    })
    return backupMap
  }

  markBackupAsOUL (reqNo) {
    const oulRequests = this.getMetaProp('OUL_REQUESTS') || []
    if (!oulRequests.includes(reqNo)) {
      oulRequests.push(reqNo)
      this.setMetaProp('OUL_REQUESTS', oulRequests)
    }
  }

  isBackupOUL (reqNo) {
    const oulRequests = this.getMetaProp('OUL_REQUESTS') || []
    return oulRequests.includes(reqNo)
  }

  /**
   * Whether a backup entry is a login. Entries with an eid carry the marker themselves; OUL_REQUESTS
   * is cached per tab, keyed by rn (unique only per tab) and never cleaned, so it is only read for
   * entries written before the marker existed.
   */
  isBackupEntryOUL (entry, reqNo) {
    if (entry && entry.eid) {
      return entry.oul === true
    }
    return this.isBackupOUL(parseInt(reqNo))
  }

  // eventKey, when known, guards against deleting another tab's event stored under a reused rn
  removeBackup (respNo, logger, eventKey) {
    const backupMap = this._readBackupMapForWrite()
    if (typeof backupMap !== 'undefined' && backupMap !== null && typeof backupMap[respNo] !== 'undefined') {
      if (eventKey && isOtherBackupEvent(backupMap[respNo], respNo, eventKey)) {
        logger.debug(`keep event: ${respNo} now holds another event, not ${eventKey}`)
        return
      }
      logger.debug(`del event: ${respNo} data-> ${backupMap[respNo].q}`)
      delete backupMap[respNo]
      this.saveToLSorCookie(LCOOKIE_NAME, backupMap)
    }
  }

  // ---------------------------------------------------------------
  // Utility
  // ---------------------------------------------------------------

  _isLocalStorageSupported () {
    return 'localStorage' in window && window.localStorage !== null && typeof window.localStorage.setItem === 'function'
  }
}
