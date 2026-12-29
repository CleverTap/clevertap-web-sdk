
import { ARP_COOKIE, MAX_TRIES, USEIP_KEY, MAX_DELAY_FREQUENCY, PUSH_DELAY_MS, WZRK_FETCH, CT_EIT_FALLBACK, MUTE_EXPIRY_KEY, INITIAL_RETRY_DELAY_MS, MAX_RETRY_DELAY_MS, OPTOUT_COOKIE_ENDSWITH, OPTOUT_KEY, LCOOKIE_NAME, LOCK_HANDOVER_DELAY_MS } from './constants'
import { isValueValid, isString, getOptInUser } from './datatypes'
import { compressData } from './encoder'
import { addToURL, getURLParam } from './url'
import { isOtherBackupEvent } from './backupQueue'
import encryptionInTransitInstance from './security/encryptionInTransit'

export default class RequestDispatcher {
  #sentEventKeys = {}
  // Event key of the request that set blockRequest for want of a gcookie
  #blockOwnerKey

  constructor ({ logger, device, account, instanceManager }) {
    this.logger = logger
    this.device = device
    this.account = account
    this.instanceManager = instanceManager
    this.networkRetryCount = 0
    this.minDelayFrequency = 0
    this.api = null // Set by RequestManager after CleverTapAPI is created
  }

  // Read transport flags from instanceManager at request time so late
  // configuration in init() (lines 968-975) is always honoured.
  // Setter propagates back so #prepareEncryptedRequest can force Fetch API.
  get enableFetchApi () { return this.instanceManager.enableFetchApi }
  set enableFetchApi (value) { this.instanceManager.enableFetchApi = value }
  get enableEncryptionInTransit () { return this.instanceManager.enableEncryptionInTransit }
  set enableEncryptionInTransit (value) { this.instanceManager.enableEncryptionInTransit = value }

  /**
   * Checks if the EIT fallback flag is set in local storage.
   * When set, the SDK should bypass encryption and use JSONP for the session.
   * @returns {boolean} - true if fallback is active
   */
  isEITFallbackActive () {
    if (!this.instanceManager.storage._isLocalStorageSupported()) {
      return false
    }
    return this.instanceManager.storage.read(CT_EIT_FALLBACK) === true
  }

  /**
   * Sets the EIT fallback flag in local storage.
   * This will cause the SDK to bypass encryption and use JSONP for the session.
   */
  setEITFallback () {
    if (this.instanceManager.storage._isLocalStorageSupported()) {
      this.instanceManager.storage.save(CT_EIT_FALLBACK, true)
      this.logger.debug('EIT fallback flag set - subsequent requests will use JSONP')
    }
  }

  /**
   * Clears the EIT fallback flag from local storage.
   * Called during clevertap.init() to reset for new session.
   */
  clearEITFallback () {
    if (this.instanceManager.storage._isLocalStorageSupported()) {
      this.instanceManager.storage.remove(CT_EIT_FALLBACK)
    }
  }

  /**
   * Retries a request via JSONP (script tag injection).
   * Used when EIT is rejected by the backend.
   * @param {string} url - The URL to send via JSONP
   * @param {Function} [onError] - Retry to schedule on failure; defaults to an unlocked JSONP retry
   * @returns {Promise<void>} Settles once the script has loaded or failed
   */
  #retryViaJSONP (url, retryAttempt = 0, onError = () => this.#scheduleRetryViaJSONP(url, retryAttempt)) {
    // Clean up any existing callback scripts
    var ctCbScripts = document.getElementsByClassName('ct-jp-cb')
    while (ctCbScripts[0] && ctCbScripts[0].parentNode) {
      ctCbScripts[0].parentNode.removeChild(ctCbScripts[0])
    }

    return new Promise((resolve) => {
      // Create and inject script tag for JSONP
      const s = document.createElement('script')
      s.setAttribute('type', 'text/javascript')
      s.setAttribute('src', url)
      s.setAttribute('class', 'ct-jp-cb')
      s.setAttribute('rel', 'nofollow')
      s.async = true
      s.onload = () => resolve()
      s.onerror = () => {
        onError()
        resolve()
      }
      document.getElementsByTagName('head')[0].appendChild(s)
      this.logger.debug('EIT fallback: req snt via JSONP -> url: ' + url)
    })
  }

  /**
   * Retries failed transport requests with an exponential delay. Once the
   * max delay has been used, the following retry starts at initial delay.
   * A 50%-100% jitter is applied to avoid retrying requests simultaneously.
   */

  #scheduleRetry (url, retryAttempt = 0, run) {
    const retryDelay = Math.min(INITIAL_RETRY_DELAY_MS * Math.pow(2, retryAttempt), MAX_RETRY_DELAY_MS)
    const delay = Math.floor(retryDelay * (0.5 + Math.random() * 0.5))
    const nextRetryAttempt = retryDelay === MAX_RETRY_DELAY_MS ? 0 : retryAttempt + 1
    this.logger.debug(`Retrying request in ${delay}ms: ${url}`)
    setTimeout(() => run(nextRetryAttempt), delay)
  }

  #scheduleRetryViaFetch (encryptedUrl, originalUrl, retryAttempt = 0) {
    this.#scheduleRetry(
      encryptedUrl, retryAttempt,
      (nextRetryAttempt) => this.handleFetchResponse(encryptedUrl, originalUrl, nextRetryAttempt)
    )
  }

  #scheduleRetryViaJSONP (url, retryAttempt = 0) {
    this.#scheduleRetry(
      url, retryAttempt,
      (nextRetryAttempt) => this.#retryViaJSONP(url, nextRetryAttempt)
    )
  }

  /**
   * Encrypts the 'd' parameter value if encryption is enabled
   * @param {string} url - The URL containing query parameters
   * @returns {Promise<{url: string, body?: string, method: string, useFallback?: boolean}>} - Modified URL with encrypted 'd' parameter
   */
  #prepareEncryptedRequest (url) {
    // Check if encryption is disabled or fallback is active
    if (!this.enableEncryptionInTransit || this.isEITFallbackActive()) {
      if (this.isEITFallbackActive() && this.enableEncryptionInTransit) {
        this.logger.debug('EIT fallback active - bypassing encryption for this session')
      }
      return Promise.resolve({ url, method: 'GET', useFallback: this.isEITFallbackActive() })
    }

    // Force Fetch API when encryption is enabled
    this.enableFetchApi = true

    try {
      // Extract query string from URL
      const urlObj = new URL(url)
      const searchParams = new URLSearchParams(urlObj.search)

      // Check if 'd' parameter exists
      const dParam = searchParams.get('d')
      if (!dParam) {
        return Promise.resolve({ url, method: 'GET' })
      }

      // Encrypt only the 'd' parameter value
      return encryptionInTransitInstance.encryptForBackend(dParam, { id: this.account.id })
        .then((encryptedData) => {
          // Replace the 'd' parameter with encrypted data
          searchParams.set('d', encryptedData)

          // Reconstruct the URL with encrypted 'd' parameter
          const newUrl = `${urlObj.protocol}//${urlObj.host}${urlObj.pathname}?${searchParams.toString()}`

          return {
            url: newUrl,
            originalUrl: url,
            method: 'GET'
          }
        })
        .catch((error) => {
          this.logger.error('Encryption failed, falling back to unencrypted request:', error)
          return { url, method: 'GET' }
        })
    } catch (error) {
      this.logger.error('URL parsing failed, falling back to unencrypted request:', error)
      return Promise.resolve({ url, method: 'GET' })
    }
  }

  /**
   * Sends one event, making sure only one tab sends it at a time.
   * @param {object} request
   * @param {string} request.url
   * @param {boolean} [request.skipARP]
   * @param {boolean} [request.sendOULFlag] - a login request
   * @param {string} [request.evtName]
   * @param {string} request.eventKey - names the event's lock and identifies its backup entry
   * @param {number|string} request.rn - the backup slot the event is stored under
   * @param {number} [request.ownReqN] - this tab's request number for a live send
   * @param {boolean} [request.isOptIn]
   * @param {string} [request.optInUser] - for an opt-in, the user who opted in (see getOptInUser)
   * @param {boolean} [request.isLiveSend] - first send of a new event
   * @param {boolean} [request.isReplay] - sent from the backup
   * @param {boolean} [request.unbacked] - the backup write failed, so there is no entry to check
   * @param {number} [request.retryAttempt] - sets the delay before the next retry after a network failure
   * @param {number} [request.tries] - attempts so far while waiting for a gcookie
   * @param {object} [request.identity] - { gcookie, arp } recorded when a live send or replay is dispatched;
   *   used if the user switches before it is sent
   * @param {boolean} [request.waitForLock] - true: queue until the lock is free; false: only take it if it is free now
   */
  sendWithLock (request) {
    const { url, skipARP, sendOULFlag, eventKey, rn, isOptIn = false, optInUser, isLiveSend = false, isReplay = false, unbacked = false, tries = 1, waitForLock = false } = request
    // Retries carry the identity already recorded, so record only on the first dispatch
    if ((isLiveSend || isReplay) && !request.identity) {
      request = { ...request, identity: this.#recordIdentity(skipARP, sendOULFlag) }
    }
    const lockName = 'CT_EV_' + this.account.id + '_' + eventKey
    const send = () => this.#fireRequest({ ...request, tries })

    if (typeof navigator === 'undefined' || !navigator.locks) {
      send()
      return
    }

    // The lock callback runs later, and the app may switch user before it does (e.g. onUserLogin
    // right after event.push). Decide opt-out now, as master did, so an opted-out user's event
    // is never sent under the next user. (Muted requests never get here: saveAndFireRequest
    // returns before sending.)
    if (isLiveSend) {
      if (this.#dropRequestDueToOptOut(url, isOptIn, optInUser)) {
        this.instanceManager.storage.removeBackup(rn, this.logger, eventKey)
        this.logger.debug('req dropped due to optout cookie: ' + this.device.gcookie)
        return
      }
      // Callers check these right away, so requests made in the same tick are still held back
      this.#setInFlightFlags(sendOULFlag, rn, eventKey)
      if (eventKey && rn !== undefined) {
        this.#sentEventKeys[rn] = eventKey
      }
    }

    let callbackRan = false
    navigator.locks.request(lockName, { ifAvailable: !waitForLock }, async (lock) => {
      callbackRan = true
      if (waitForLock) {
        // The previous holder may have just removed this event from the backup, and localStorage changes
        // take a moment to reach other tabs. Checked too soon, the event looks undelivered and is sent twice.
        await new Promise((resolve) => setTimeout(resolve, LOCK_HANDOVER_DELAY_MS))
      }
      // The app may have gone offline since the pass picked this up: leave it in the backup for the next pass
      if (isReplay && this.instanceManager.state.offline) {
        this.logger.debug('Offline, leaving replay in backup: ' + eventKey)
        return
      }
      const inFlightKey = this.#sentEventKeys[rn]
      if (isReplay && inFlightKey && inFlightKey !== eventKey) {
        this.logger.debug('Another event is in flight under rn ' + rn + ', leaving replay in backup: ' + eventKey)
        return
      }
      if (!lock) {
        // Another tab is sending this event. Queue for the lock: the browser grants it as soon as that tab
        // finishes or closes, and the backup check below then sends the event only if it wasn't delivered.
        this.logger.debug('Lock not available, waiting for it: ' + eventKey)
        this.#resend(request, { waitForLock: true })
        return
      }

      if (!isLiveSend && !unbacked) {
        // An event this tab couldn't save exists only in its own map, so check that. Anything else is
        // checked in storage, where an ack from another tab shows up even if this tab's map is pinned.
        const storageOnly = !this.instanceManager.storage.isUnsavedEvent(eventKey)
        const backupMap = this.instanceManager.storage.readFromLSorCookie(LCOOKIE_NAME, { skipCache: true, storageOnly })
        const entry = backupMap ? backupMap[rn] : undefined
        if (typeof entry === 'undefined') {
          this.logger.debug('Backup entry gone after lock acquire, skipping: ' + rn)
          this.#releaseSkippedSend(sendOULFlag, eventKey, rn)
          return
        }
        // rn is only unique per tab: another tab may have reused it for a different event
        if (isOtherBackupEvent(entry, rn, eventKey)) {
          this.logger.debug('Backup entry ' + rn + ' now holds another event, skipping: ' + eventKey)
          this.#releaseSkippedSend(sendOULFlag, eventKey, rn)
          return
        }
      }

      await send()
    }).catch((e) => {
      if (!callbackRan) {
        // Locks unusable here (e.g. opaque origin): send without dedupe rather than lose the event
        this.logger.debug('Lock request failed, sending without lock: ' + eventKey, e)
        send()
      } else {
        this.logger.error('Error while sending locked request: ' + eventKey, e)
      }
    })
  }

  // Every later attempt at a request goes through here. It is no longer a live send, and first tries the
  // lock without waiting; overrides says what else changes for this attempt.
  #resend (request, overrides) {
    this.sendWithLock({ ...request, isLiveSend: false, waitForLock: false, ...overrides })
  }

  #scheduleResend (request) {
    this.#scheduleRetry(request.url, request.retryAttempt, (retryAttempt) => this.#resend(request, { retryAttempt }))
  }

  // blockRequest: with no gcookie yet, hold other requests until this one returns one
  // isOULInProgress: hold other requests until the login response sets the new identity
  #setInFlightFlags (sendOULFlag, rn, eventKey) {
    if (!isValueValid(this.device.gcookie)) {
      // The request that closes the gate owns it: if it is skipped, no response will reach this tab to open it
      if (!this.instanceManager.state.blockRequest) {
        this.#blockOwnerKey = eventKey
      }
      this.instanceManager.state.blockRequest = true
    } else {
      // The owner's response has set the gcookie: a later skip of its key must not reopen a gate closed since
      this.#blockOwnerKey = undefined
    }
    if (sendOULFlag) {
      // The login that opens the gate owns it, so its response (by rn) or a skip (by key) can close it.
      // Replays need this: only live logins are registered in saveAndFireRequest. A login sent while
      // another holds the gate leaves that one's registration alone.
      if (!this.instanceManager.isOULInProgress && rn !== undefined && eventKey) {
        this.instanceManager.oulReqN = parseInt(rn)
        this.instanceManager.oulEventKey = eventKey
      }
      this.instanceManager.isOULInProgress = true
    }
  }

  // Our login was dropped, or its entry is gone: no response will reach this tab to clear the flag.
  // Keeps this tab's identity rather than reading another tab's from storage.
  // Matched by event key, not rn: a stale attempt for another tab's login under a reused rn must not clear it.
  #releaseSkippedLogin (sendOULFlag, eventKey) {
    if (sendOULFlag && this.instanceManager.isOULInProgress && eventKey &&
      this.instanceManager.oulEventKey === eventKey) {
      this.instanceManager.isOULInProgress = false
    }
  }

  #releaseSkippedSend (sendOULFlag, eventKey, rn) {
    this.#releaseSkippedLogin(sendOULFlag, eventKey)
    if (eventKey && this.#sentEventKeys[rn] === eventKey) {
      delete this.#sentEventKeys[rn]
    }
    if (isValueValid(this.device.gcookie) || this.instanceManager.isOULInProgress) {
      return
    }
    if (isValueValid(this.device.refreshGuid()) || (eventKey && this.#blockOwnerKey === eventKey)) {
      this.#blockOwnerKey = undefined
      this.instanceManager.state.blockRequest = false
    }
  }

  // The identity a live send is created under. Logins carry neither gcookie nor ARP, and
  // skipARP sends no stored ARP, so no ARP is recorded for them.
  #recordIdentity (skipARP, sendOULFlag) {
    return {
      gcookie: this.device.gcookie,
      arp: sendOULFlag || skipARP === true ? undefined : this.#readARP()
    }
  }

  // ANCHOR - Requests get fired from here
  // request: see sendWithLock. Requests sent without a lock have no eventKey.
  #fireRequest (request) {
    const { skipARP, sendOULFlag, evtName, eventKey, rn: backupRn, isOptIn = false, optInUser, ownReqN, tries } = request
    let url = request.url
    // The recorded identity is used only when the app has switched to another user since the request
    // was made. For the same user the current gcookie and ARP are used, as on master, so a later
    // opt-out (A -> A:OO) still drops it and retries don't send stale ARP. Recorded without a gcookie
    // means this browser had no identity yet: use the one the first response sets.
    const recorded = request.identity
    const identity = recorded && isValueValid(recorded.gcookie) &&
      getOptInUser(recorded.gcookie) !== getOptInUser(this.device.gcookie)
      ? recorded
      : null
    const gcookie = identity ? identity.gcookie : this.device.gcookie
    const originalUrl = url
    // Own number, not REQ_N: after the async lock REQ_N may already count later requests
    const gateReqN = ownReqN ?? this.instanceManager.state.globalCache.REQ_N
    // Check if SDK is muted (for churned accounts) - drop request silently
    const muteExpiry = this.instanceManager.storage.readFromLSorCookie(MUTE_EXPIRY_KEY)
    if (muteExpiry && muteExpiry > 0 && Date.now() < muteExpiry) {
      const rn = parseInt(getURLParam(url, 'rn'))
      this.instanceManager.storage.removeBackup(rn, this.logger, eventKey)
      this.logger.debug('Request dropped - SDK is muted until ' + new Date(muteExpiry).toISOString())
      this.#releaseSkippedLogin(sendOULFlag, eventKey)
      // Nothing is sent while muted, so no response would clear an identity block set for this request
      this.instanceManager.state.blockRequest = false
      return Promise.resolve()
    }

    if (this.#dropRequestDueToOptOut(url, isOptIn, optInUser, gcookie)) {
      const rn = parseInt(getURLParam(url, 'rn'))
      this.instanceManager.storage.removeBackup(rn, this.logger, eventKey)
      this.logger.debug('req dropped due to optout cookie: ' + gcookie)
      this.#releaseSkippedLogin(sendOULFlag, eventKey)
      return Promise.resolve()
    }

    // Mute and opt-out are already checked above, so set the flags directly
    this.#setInFlightFlags(sendOULFlag, backupRn, eventKey)
    /**
     * if the gcookie is null
     * and the request is not the first request
     * and the tries are less than max tries
     * keep retrying
     */

    if (evtName && evtName === WZRK_FETCH) {
      // New retry mechanism
      if (!isValueValid(gcookie) && (this.instanceManager.state.globalCache.RESP_N < gateReqN - 1)) {
        setTimeout(() => {
          this.logger.debug(`retrying fire request for url: ${url}, tries: ${this.networkRetryCount}`)
          if (eventKey) {
            // Same as the unkeyed path: the follow-up drops evtName and skips the gcookie wait
            this.#resend(request, { evtName: undefined, tries: MAX_TRIES })
          } else {
            this.#fireRequest({ url, skipARP, sendOULFlag })
          }
        }, this.getDelayFrequency())
        return Promise.resolve()
      }
    } else {
      // Skip retry for OUL requests -- they must be sent immediately since they
      // establish the new user identity and will set the gcookie on response.
      if (!sendOULFlag &&
        !isValueValid(gcookie) &&
        (this.instanceManager.state.globalCache.RESP_N < gateReqN - 1) &&
        tries < MAX_TRIES) {
        // if ongoing First Request is in progress, initiate retry
        setTimeout(() => {
          this.logger.debug(`retrying fire request for url: ${url}, tries: ${tries}`)
          if (eventKey) {
            this.#resend(request, { tries: tries + 1 })
          } else {
            this.#fireRequest({ url, skipARP, sendOULFlag, tries: tries + 1 })
          }
        }, 50)
        return Promise.resolve()
      }
    }

    // Login requests carry no gcookie or ARP; isOULInProgress is set in #setInFlightFlags
    if (!sendOULFlag) {
      if (isValueValid(gcookie)) {
        // add gcookie to url
        url = addToURL(url, 'gc', gcookie)
      }
      url = this.#addARPToRequest(url, skipARP, identity)
    }

    url = addToURL(url, 'tries', tries) // Add tries to URL
    url = addToURL(url, 'origin', window?.location?.origin ?? window?.location?.href) // Add origin to URL

    url = this.#addUseIPToRequest(url)
    url = addToURL(url, 'r', new Date().getTime()) // add epoch to beat caching of the URL
    // TODO: Figure out a better way to handle plugin check
    if (window.clevertap?.hasOwnProperty('plugin') || window.wizrocket?.hasOwnProperty('plugin')) {
      // used to add plugin name in request parameter
      const plugin = window.clevertap.plugin || window.wizrocket.plugin
      url = addToURL(url, 'ct_pl', plugin)
    }
    if (url.indexOf('chrome-extension:') !== -1) {
      url = url.replace('chrome-extension:', 'https:')
    }

    if (eventKey) {
      this.#sentEventKeys[getURLParam(originalUrl, 'rn')] = eventKey
    }

    // Prepare request with optional encryption
    return this.#prepareEncryptedRequest(url)
      .then((requestConfig) => {
        // TODO: Try using Function constructor instead of appending script.
        var ctCbScripts = document.getElementsByClassName('ct-jp-cb')
        while (ctCbScripts[0] && ctCbScripts[0].parentNode) {
          ctCbScripts[0].parentNode.removeChild(ctCbScripts[0])
        }

        // Use the instance flag instead of the global $ct map
        // When encryption is enabled (and not in fallback mode), always use Fetch API
        // If fallback is active, use JSONP regardless of encryption setting
        const shouldUseJSONP = (!this.enableFetchApi && !this.enableEncryptionInTransit) || requestConfig.useFallback
        if (shouldUseJSONP) {
          return new Promise((resolve) => {
            const s = document.createElement('script')
            s.setAttribute('type', 'text/javascript')
            s.setAttribute('src', requestConfig.url)
            s.setAttribute('class', 'ct-jp-cb')
            s.setAttribute('rel', 'nofollow')
            s.async = true
            s.onload = () => resolve()
            s.onerror = () => {
              if (eventKey) {
                this.#scheduleResend(request)
              } else {
                this.#scheduleRetryViaJSONP(requestConfig.url)
              }
              resolve()
            }
            document.getElementsByTagName('head')[0].appendChild(s)
            this.logger.debug('req snt -> url: ' + requestConfig.url)
          })
        } else {
          return this.handleFetchResponse(requestConfig.url, requestConfig.originalUrl, 0, eventKey ? request : undefined)
        }
      })
      .catch((error) => {
        this.logger.error('Request preparation failed:', error)
      })
  }

  /**
   *
   * @param {string} url
   * @param {*} skipARP
   * @param {boolean} sendOULFlag
   */
  fireRequest (url, skipARP, sendOULFlag, evtName) {
    this.#fireRequest({ url, skipARP, sendOULFlag, evtName, tries: 1 })
  }

  // gcookie: the one this attempt is sent with
  #dropRequestDueToOptOut (url, isOptIn = false, optInUser, gcookie = this.device.gcookie) {
    if (this.instanceManager.state.isOptInRequest || !isValueValid(gcookie) || !isString(gcookie)) {
      this.instanceManager.state.isOptInRequest = false
      return false
    }
    // Per-request opt-in (carried through retries and replays); never touches the shared flag.
    // It bypasses opt-out only for the user who opted in, with or without the ':OO' suffix: the app
    // may have switched to another user since the request was made.
    if (isOptIn && isValueValid(optInUser) && getOptInUser(gcookie) === optInUser) {
      return false
    }
    // Never drop an opt-out: the server may still have the user opted in (e.g. an opt-in is in flight,
    // or its response was ignored after a reload) even though the gcookie here ends in ':OO'
    if (getURLParam(url, OPTOUT_KEY) === 'true') {
      return false
    }
    return gcookie.slice(-3) === OPTOUT_COOKIE_ENDSWITH
  }

  /**
   * Returns (and forgets) the event key last sent under this request number,
   * so the response only removes the backup entry it acknowledges.
   * @param {number|string} rn
   * @returns {string|undefined}
   */
  takeSentEventKey (rn) {
    const eventKey = this.#sentEventKeys[rn]
    delete this.#sentEventKeys[rn]
    return eventKey
  }

  #addUseIPToRequest (pageLoadUrl) {
    var useIP = this.instanceManager.storage.getMetaProp(USEIP_KEY)
    if (typeof useIP !== 'boolean') {
      useIP = false
    }
    return addToURL(pageLoadUrl, USEIP_KEY, useIP ? 'true' : 'false')
  };

  // identity: recorded with a live send; its ARP is used as recorded, even when there was none
  #addARPToRequest (url, skipResARP, identity) {
    if (skipResARP === true) {
      const _arp = {}
      _arp.skipResARP = true
      return addToURL(url, 'arp', compressData(JSON.stringify(_arp), this.logger))
    }
    if (this.instanceManager.storage._isLocalStorageSupported()) {
      let arpData
      if (identity) {
        arpData = identity.arp
      } else {
        arpData = this.instanceManager.storage.readFromLSorCookie(ARP_COOKIE)
        if (arpData) {
          delete arpData.d_e
        }
      }
      return addToURL(url, 'arp', compressData(JSON.stringify(arpData), this.logger))
    }
    return url
  }

  // A copy without d_e, so later changes to the stored ARP don't reach a recorded identity
  #readARP () {
    if (!this.instanceManager.storage._isLocalStorageSupported()) {
      return undefined
    }
    const arpData = this.instanceManager.storage.readFromLSorCookie(ARP_COOKIE)
    if (!arpData || typeof arpData !== 'object') {
      return arpData
    }
    const copy = { ...arpData }
    delete copy.d_e
    return copy
  }

  // lockedRequest: the request, when it was sent under its event lock; its retries go back through the lock
  handleFetchResponse (encryptedUrl, originalUrl, retryCount = 0, lockedRequest = undefined) {
    const fetchOptions = {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'X-CleverTap-Encryption-Enabled': 'true'
      }
    }

    return fetch(encryptedUrl, fetchOptions)
      .then((response) => {
        // Check for SDK mute headers (progressive muting for churned accounts)
        // X-WZRK-MUTE-DURATION contains epoch timestamp in ms
        const muteDurationHeader = response.headers.get('X-WZRK-MUTE-DURATION')
        if (muteDurationHeader) {
          const muteExpiryMs = parseInt(muteDurationHeader, 10)
          if (!isNaN(muteExpiryMs) && muteExpiryMs > 0) {
            this.instanceManager.storage.saveToLSorCookie(MUTE_EXPIRY_KEY, muteExpiryMs)
            this.logger.info(`SDK muted until: ${new Date(muteExpiryMs).toISOString()}`)
          }
        }

        if (!response.ok) {
          // Handle 402 (Payment Required) or 419: Encryption not enabled for account
          if (response.status === 402 || response.status === 419) {
            this.logger.error('Encryption in Transit is disabled on server side')

            // Set the fallback flag for this session
            this.setEITFallback()

            // Retry with JSONP using the original unencrypted URL
            if (originalUrl && originalUrl !== encryptedUrl) {
              this.logger.debug('Retrying request via JSONP without encryption')
              // Returned so a held lock stays held until the fallback script finishes
              const onError = lockedRequest
                ? () => this.#scheduleResend(lockedRequest)
                : undefined
              return this.#retryViaJSONP(originalUrl, 0, onError).then(() => null) // null signals it was handled via JSONP
            }

            throw new Error(`Encryption not enabled for account: ${response.statusText}`)
          }

          // Handle 420: Failed to decrypt payload
          if (response.status === 420) {
            if (retryCount < 3) {
              this.logger.debug(`Retrying request due to 420 error, attempt ${retryCount + 1} of 3`)
              // Retry the same encrypted request
              return this.handleFetchResponse(encryptedUrl, originalUrl, retryCount + 1, lockedRequest)
            } else {
              this.logger.error('Failed to decrypt payload after 3 retries')
              throw new Error('Failed to decrypt payload')
            }
          }

          if (response.status >= 500 && response.status < 600) {
            throw new Error(`Network response was not ok: ${response.statusText}`)
          }
        }
        return response.text()
      })
      .then((rawResponse) => {
        // Skip processing if this is a JSONP fallback (null response) or a retry promise
        if (rawResponse === null || rawResponse instanceof Promise) {
          return rawResponse
        }

        // Phase 2: Attempt to decrypt the response if it might be encrypted
        const tryDecryption = () => {
          if (rawResponse && rawResponse.length > 0 && this.enableEncryptionInTransit) {
            return encryptionInTransitInstance.decryptFromBackend(rawResponse)
              .then((decryptedResponse) => {
                this.logger.debug('Successfully decrypted response')
                return decryptedResponse
              })
              .catch((decryptError) => {
                // If decryption fails, assume the response was not encrypted
                this.logger.debug('Response decryption failed, assuming unencrypted:', decryptError.message)
                return rawResponse
              })
          }
          return Promise.resolve(rawResponse)
        }

        return tryDecryption()
      })
      .then((processedResponse) => {
        // Skip processing if this is a recursive promise
        if (processedResponse instanceof Promise) {
          return processedResponse
        }

        // Parse the final response as JSON
        let jsonResponse
        try {
          jsonResponse = JSON.parse(processedResponse)
        } catch (parseError) {
          this.logger.error('Failed to parse response as JSON:', parseError)
          throw new Error('Invalid JSON response')
        }

        const { tr, meta, wpe } = jsonResponse
        if (tr) {
          this.api.tr(tr)
        }
        if (meta) {
          const { g, sid, rf, rn, optOut } = meta
          if (g && sid !== undefined && rf !== undefined && rn !== undefined) {
            const parsedRn = parseInt(rn)

            // Include optOut as 5th parameter if present
            if (optOut !== undefined) {
              this.api.s(g, sid, rf, parsedRn, optOut)
            } else {
              this.api.s(g, sid, rf, parsedRn)
            }
          }
        }
        if (wpe) {
          this.api.enableWebPush(wpe.enabled, wpe.key)
        }
        this.logger.debug('req snt -> url: ' + encryptedUrl)
      })
      .catch((error) => {
        if (error.message) {
          if (error.message.includes('EIT decryption failed')) {
            this.logger.error('EIT decryption failed', error)
            // Safely ignore the response payload and proceed without applying server changes
            return
          } else if (error.message.includes('Network response was not ok')) {
            this.logger.error('Network response was not ok', error)
            if (lockedRequest) {
              this.#scheduleResend(lockedRequest)
            } else {
              this.#scheduleRetryViaFetch(encryptedUrl, originalUrl, retryCount)
            }
            return
          }
        }
        this.logger.error('Fetch error:', error)
      })
  }

  getDelayFrequency () {
    this.logger.debug('Network retry #' + this.networkRetryCount)

    // Retry with delay as 1s for first 10 retries
    if (this.networkRetryCount < 10) {
      this.logger.debug(this.account.id, 'Failure count is ' + this.networkRetryCount + '. Setting delay frequency to 1s')
      this.minDelayFrequency = PUSH_DELAY_MS // Reset minimum delay to 1s
      return this.minDelayFrequency
    }

    if (this.account.region == null) {
      // Retry with delay as 1s if region is null in case of eu1
      this.logger.debug(this.account.id, 'Setting delay frequency to 1s')
      return PUSH_DELAY_MS
    } else {
      // Retry with delay as minimum delay frequency and add random number of seconds to scatter traffic
      const randomDelay = (Math.floor(Math.random() * 10) + 1) * 1000
      this.minDelayFrequency += randomDelay
      if (this.minDelayFrequency < MAX_DELAY_FREQUENCY) {
        this.logger.debug(this.account.id, 'Setting delay frequency to ' + this.minDelayFrequency)
        return this.minDelayFrequency
      } else {
        this.minDelayFrequency = PUSH_DELAY_MS
      }
      this.logger.debug(this.account.id, 'Setting delay frequency to ' + this.minDelayFrequency)
      return this.minDelayFrequency
    }
  }
}
