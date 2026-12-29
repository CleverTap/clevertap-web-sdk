import { SCOOKIE_PREFIX, CAMP_COOKIE_NAME, CLEAR, EVT_PUSH, EV_COOKIE, FIRE_PUSH_UNREGISTERED, LCOOKIE_NAME, PUSH_SUBSCRIPTION_DATA, WEBPUSH_LS_KEY, MUTE_EXPIRY_KEY } from '../util/constants'
import { getOptInUser, isObjectEmpty, isValueValid, removeUnsupportedChars, safeJSONParse } from '../util/datatypes'
import { getNow } from '../util/datetime'
import { compressData } from '../util/encoder'
import RequestDispatcher from '../util/requestDispatcher'
import { $ct } from '../util/storage'
import { addToURL } from '../util/url'
import { getCampaignObjForLc } from '../util/clevertap'
import { getLegacyBackupKey, pruneBackupMap } from '../util/backupQueue'

// Global request number counter shared across all instances to prevent
// JSONP response routing collisions in _apiMap
let _globalReqN = 0

const _tabId = Math.random().toString(36).slice(2, 8)
let _evtSeq = 0
function createEventKey () {
  return Date.now() + '-' + _tabId + '-' + (_evtSeq++)
}

// Tab id of the tab that created an event: keys are '<time>-<tabId>-<seq>'; 'legacy-...' and older entries have none
function getEventTabId (eventKey) {
  if (typeof eventKey !== 'string' || eventKey.indexOf('legacy-') === 0) {
    return null
  }
  const parts = eventKey.split('-')
  return parts.length === 3 ? parts[1] : null
}

function getTabLockName (accountId, tabId) {
  return 'CT_TAB_' + accountId + '_' + tabId
}

// Held for this tab's whole life; the browser releases it when the tab closes or reloads.
// Other tabs read it to tell whether the tab that created a login request is still open.
const _heldTabLocks = {}
function holdTabLock (accountId) {
  if (!accountId || _heldTabLocks[accountId] || typeof navigator === 'undefined' || !navigator.locks) {
    return
  }
  _heldTabLocks[accountId] = true
  navigator.locks.request(getTabLockName(accountId, _tabId), () => new Promise(() => {})).catch(() => {})
}

export default class RequestManager {
  #logger
  #account
  #device
  #session
  #isPersonalisationActive
  #instanceManager
  #clearCookie = false
  #seqNo = 0
  #requestTime = 0
  processingBackup = false
  processedBackup = false

  constructor ({ logger, account, device, session, isPersonalisationActive, instanceManager }) {
    this.#logger = logger
    this.#account = account
    this.#device = device
    this.#session = session
    this.#isPersonalisationActive = isPersonalisationActive
    this.#instanceManager = instanceManager

    this.dispatcher = new RequestDispatcher({ logger, device, account, instanceManager })
  }

  /**
 * Unified backup processing method
 * @param {boolean} oulOnly - If true, process only OUL requests. If false, process all backup requests.
 */
  processBackupEvents (oulOnly = false) {
    // Nothing can be sent while offline, so don't use up this page's one replay: setOffline(false) runs it
    if (this.#instanceManager.state.offline) {
      this.#logger.debug('Offline, backup events will be processed once online')
      return
    }

    const backupMap = this.#instanceManager.storage.readFromLSorCookie(LCOOKIE_NAME, { skipCache: true })
    if (typeof backupMap === 'undefined' || backupMap === null) {
      return
    }

    if (this.processingBackup || this.processedBackup) {
      this.#logger.debug('Backup processing already in progress or completed..')
      return
    }

    this.processingBackup = true

    const keysBeforePrune = Object.keys(backupMap)
    pruneBackupMap(backupMap, this.#logger)
    if (Object.keys(backupMap).length !== keysBeforePrune.length) {
      this.#instanceManager.storage.saveToLSorCookie(LCOOKIE_NAME, backupMap)
    }

    // A login from another tab that is still open is left to that tab: it retries it and gets its own
    // response. Sent from here, this tab would take that login's identity. Only look up open tabs when needed.
    const hasOtherTabLogin = Object.keys(backupMap).some((idx) => {
      const tabId = getEventTabId(backupMap[idx] && backupMap[idx].eid)
      return tabId && tabId !== _tabId && this.#instanceManager.storage.isBackupEntryOUL(backupMap[idx], idx)
    })
    if (!hasOtherTabLogin || typeof navigator === 'undefined' || !navigator.locks || !navigator.locks.query) {
      this.#replayBackups(backupMap, oulOnly, null)
      return
    }
    navigator.locks.query()
      .then((state) => new Set([...(state.held || []), ...(state.pending || [])].map((lock) => lock.name)))
      .catch(() => null) // Can't tell which tabs are open: replay everything, as before
      .then((openTabLocks) => this.#replayBackups(backupMap, oulOnly, openTabLocks))
  }

  /**
   * @param {Set<string>|null} openTabLocks - tab locks currently held or requested; null replays every login
   */
  #replayBackups (backupMap, oulOnly, openTabLocks) {
    // Events held back by a login in progress belong to the new user: sent now, they could go out without a
    // gcookie. Replay only the login; its response processes the rest, so leave that pass available.
    const holdForLogin = !oulOnly && this.#instanceManager.isOULInProgress
    try {
      for (const idx in backupMap) {
        if (backupMap.hasOwnProperty(idx)) {
          try {
            const backupEvent = backupMap[idx]

            if (typeof backupEvent.fired !== 'undefined') {
              continue
            }

            const isOULRequest = this.#instanceManager.storage.isBackupEntryOUL(backupEvent, idx)
            const shouldProcess = oulOnly || holdForLogin ? isOULRequest : true

            const creatorTabId = getEventTabId(backupEvent.eid)
            if (isOULRequest && openTabLocks && creatorTabId && creatorTabId !== _tabId &&
              openTabLocks.has(getTabLockName(this.#account.id, creatorTabId))) {
              // Left to the creator; if it closes without sending, the next page load replays it, as on master
              this.#logger.debug(`Skipping login backup ${idx}: the tab that created it is still open`)
              continue
            }

            if (shouldProcess) {
              this.#replayEntry(idx, backupEvent, isOULRequest)
            }
          } catch (e) {
            this.#logger.error('Error processing backup event', idx, e)
          }
        }
      }
    } finally {
      this.processingBackup = false
      this.processedBackup = !holdForLogin
    }
  }

  #replayEntry (idx, backupEvent, isOULRequest) {
    this.#logger.debug(`Processing ${isOULRequest ? 'OUL' : 'regular'} backup event : ${backupEvent.q}`)

    if (typeof backupEvent.q === 'undefined') {
      this.#logger.error('Backup event is malformed.. removing from backup', backupEvent)
      this.#instanceManager.storage.removeBackup(idx, this.#logger)
      return
    }
    // Use safe JSON parsing to prevent injection attacks
    const session = safeJSONParse(this.#instanceManager.storage.readCookie(SCOOKIE_PREFIX), null)
    // Keep stored backupEvent.q unchanged so session suffix is not persisted/duplicated on retry
    let requestUrl = backupEvent.q
    if (session?.s) {
      requestUrl = requestUrl + '&s=' + session.s
    }
    // Register in JSONP dispatcher so response routes to this instance
    if (window.$WZRK_WR && window.$WZRK_WR._apiMap && this.dispatcher && this.dispatcher.api) {
      window.$WZRK_WR._apiMap[parseInt(idx)] = this.dispatcher.api
    }
    // Entries from older SDKs have no eid; derive one from stored fields so every tab locks the same name
    const replayEid = backupEvent.eid || getLegacyBackupKey(idx, backupEvent)
    // og is the user who opted in. The dispatcher checks it against the gcookie it sends with, since the
    // app may switch user before the lock callback or a retry runs
    this.dispatcher.sendWithLock({
      url: requestUrl,
      sendOULFlag: isOULRequest,
      eventKey: replayEid,
      rn: idx,
      isOptIn: backupEvent.isOptIn === true,
      optInUser: backupEvent.og,
      isReplay: true
    })
  }

  addSystemDataToObject (dataObject, ignoreTrim) {
    // ignore trim for chrome notifications; undefined everywhere else
    if (typeof ignoreTrim === 'undefined') {
      dataObject = removeUnsupportedChars(dataObject, this.#logger)
    }

    if (!isObjectEmpty(this.#logger.wzrkError)) {
      dataObject.wzrk_error = this.#logger.wzrkError
      this.#logger.wzrkError = {}
    }

    dataObject.id = this.#account.id

    if (isValueValid(this.#device.gcookie)) {
      dataObject.g = this.#device.gcookie
    }

    const obj = this.#session.getSessionCookieObject()
    dataObject.s = obj.s // session cookie
    dataObject.pg = (typeof obj.p === 'undefined') ? 1 : obj.p // Page count
    let proto = document.location.protocol
    proto = proto.replace(':', '')
    const locale = this.#instanceManager.state.locale
    dataObject.af = { ...dataObject.af, lib: 'web-sdk-v$$PACKAGE_VERSION$$', protocol: proto, ...this.#instanceManager.state.flutterVersion, ...(locale && { locale }) } // app fields
    try {
      if (sessionStorage.hasOwnProperty('WZRK_D') || sessionStorage.getItem('WZRK_D')) {
        dataObject.debug = true
      }
    } catch (e) {
      this.#logger.debug('Error in reading WZRK_D from session storage')
    }

    return dataObject
  }

  addFlags (data) {
    // check if cookie should be cleared.
    this.#clearCookie = this.#instanceManager.storage.getAndClearMetaProp(CLEAR)
    if (this.#clearCookie !== undefined && this.#clearCookie) {
      data.rc = true
      this.#logger.debug('reset cookie sent in request and cleared from meta for future requests.')
    }
    if (this.#isPersonalisationActive()) {
      const lastSyncTime = this.#instanceManager.storage.getMetaProp('lsTime')
      const expirySeconds = this.#instanceManager.storage.getMetaProp('exTs')

      // dsync not found in local storage - get data from server
      if (typeof lastSyncTime === 'undefined' || typeof expirySeconds === 'undefined') {
        data.dsync = true
        return
      }
      const now = getNow()
      // last sync time has expired - get fresh data from server
      if (lastSyncTime + expirySeconds < now) {
        data.dsync = true
      }
    }
  }

  /**
   * Called when the current user opts out: removes their queued opt-ins, which would otherwise be
   * replayed later and opt them back in. Other users' opt-ins are left alone.
   */
  cancelQueuedOptIns () {
    const user = getOptInUser(this.#device.gcookie)
    if (!user) {
      return
    }
    const backupMap = this.#instanceManager.storage.readFromLSorCookie(LCOOKIE_NAME, { skipCache: true }) || {}
    Object.keys(backupMap).forEach((rn) => {
      const entry = backupMap[rn]
      if (entry && entry.isOptIn && entry.og === user) {
        this.#instanceManager.storage.removeBackup(rn, this.#logger, entry.eid)
      }
    })
  }

  // saves url to backup cache and fires the request
  /**
   *
   * @param {string} url
   * @param {boolean} override whether the request can go through or not
   * @param {Boolean} sendOULFlag - true in case of a On User Login request
   */
  saveAndFireRequest (url, override, sendOULFlag, evtName) {
    // Consume the one-shot opt-in flag so it binds to the privacy request that set it
    const isOptIn = this.#instanceManager.state.isOptInRequest
    this.#instanceManager.state.isOptInRequest = false

    // Check if SDK is muted (for churned accounts) - drop request silently
    // Unlike offline mode, muted requests are NOT saved to backup
    const muteExpiry = this.#instanceManager.storage.readFromLSorCookie(MUTE_EXPIRY_KEY)
    if (muteExpiry && muteExpiry > 0 && Date.now() < muteExpiry) {
      this.#logger.debug('Request dropped - SDK is muted')
      return
    }

    const now = getNow()

    // Get the next available request number that doesn't conflict with existing backups
    const nextReqN = this.#getNextAvailableReqN()

    // For the first request of this instance, align RESP_N to avoid false retries.
    // The global counter may have advanced past 0 due to other instances, creating a
    // gap (RESP_N=0, REQ_N=4) that the retry logic misinterprets as pending requests.
    if (this.#instanceManager.state.globalCache.REQ_N === 0) {
      this.#instanceManager.state.globalCache.RESP_N = nextReqN - 1
    }
    this.#instanceManager.state.globalCache.REQ_N = nextReqN

    // Register this request number in the JSONP dispatcher so responses route to this instance
    if (window.$WZRK_WR && window.$WZRK_WR._apiMap && this.dispatcher && this.dispatcher.api) {
      window.$WZRK_WR._apiMap[nextReqN] = this.dispatcher.api
    }

    url = addToURL(url, 'rn', nextReqN)
    const data = url + '&i=' + now + '&sn=' + this.#seqNo
    // Before the backup write, so other tabs never see this tab's entries without its lock
    holdTabLock(this.#account.id)
    const eventKey = createEventKey()
    const optInUser = isOptIn ? getOptInUser(this.#device.gcookie) : undefined
    const backedUp = this.#instanceManager.storage.backupEvent({ data, reqNo: nextReqN, eventKey, isOptIn, optInUser, isOUL: !!sendOULFlag }, this.#logger)

    // Also recorded in OUL_REQUESTS, which older SDKs read
    if (sendOULFlag) {
      this.#instanceManager.storage.markBackupAsOUL(nextReqN)
    }

    // if offline is set to true, save the request in backup and return
    if (this.#instanceManager.state.offline || this.#instanceManager.state.delayEvents) return

    // if there is no override
    // and an OUL request is not in progress
    // then process the request as it is
    // else block the request
    // note - blockRequest should ideally be used for override
    if ((!override || (this.#clearCookie !== undefined && this.#clearCookie)) && !this.#instanceManager.isOULInProgress) {
      if (now === this.#requestTime) {
        this.#seqNo++
      } else {
        this.#requestTime = now
        this.#seqNo = 0
      }
      if (sendOULFlag) {
        this.#instanceManager.oulReqN = nextReqN
        this.#instanceManager.oulEventKey = eventKey
      }
      this.dispatcher.sendWithLock({
        url: data,
        sendOULFlag,
        evtName,
        eventKey,
        rn: nextReqN,
        ownReqN: nextReqN,
        isOptIn,
        optInUser,
        isLiveSend: true,
        unbacked: !backedUp
      })
    } else {
      this.#logger.debug(`Not fired due to override - ${this.#instanceManager.state.blockRequest} or clearCookie - ${this.#clearCookie} or OUL request in progress - ${this.#instanceManager.isOULInProgress}`)
    }
  }

  #getNextAvailableReqN () {
    // Read existing backup data to check for conflicts
    const backupMap = this.#instanceManager.storage.readFromLSorCookie(LCOOKIE_NAME, { skipCache: true })

    // Use the global counter to ensure unique request numbers across all instances.
    // This prevents JSONP _apiMap collisions where two instances both use rn=1.
    _globalReqN++
    let candidateReqN = _globalReqN

    // Also ensure it's greater than this instance's REQ_N
    if (candidateReqN <= this.#instanceManager.state.globalCache.REQ_N) {
      candidateReqN = this.#instanceManager.state.globalCache.REQ_N + 1
      _globalReqN = candidateReqN
    }

    // If no backup data exists, use the candidate
    if (!backupMap || typeof backupMap !== 'object') {
      return candidateReqN
    }

    // Keep incrementing until we find a request number that doesn't exist in backup
    while (backupMap.hasOwnProperty(candidateReqN.toString())) {
      candidateReqN++
      _globalReqN = candidateReqN
      this.#logger.debug(`Request number ${candidateReqN - 1} already exists in backup, trying ${candidateReqN}`)
    }

    this.#logger.debug(`Using request number: ${candidateReqN}`)
    return candidateReqN
  }

  unregisterTokenForGuid (givenGUID) {
    const payload = this.#instanceManager.storage.readFromLSorCookie(PUSH_SUBSCRIPTION_DATA)
    // Send unregister event only when token is available
    if (payload) {
      const data = {}
      data.type = 'data'
      if (isValueValid(givenGUID)) {
        data.g = givenGUID
      }
      data.action = 'unregister'
      data.id = this.#account.id

      const obj = this.#session.getSessionCookieObject()

      data.s = obj.s // session cookie
      const compressedData = compressData(JSON.stringify(data), this.#logger)

      let pageLoadUrl = this.#account.dataPostURL
      pageLoadUrl = addToURL(pageLoadUrl, 'type', 'data')
      pageLoadUrl = addToURL(pageLoadUrl, 'd', compressedData)
      this.dispatcher.fireRequest(pageLoadUrl, true)
      this.#instanceManager.storage.saveToLSorCookie(FIRE_PUSH_UNREGISTERED, false)
    }
    // REGISTER TOKEN
    this.registerToken(payload)
  }

  registerToken (payload) {
    if (!payload) return
    // add gcookie etc to the payload
    payload = this.addSystemDataToObject(payload, true)
    payload = JSON.stringify(payload)
    let pageLoadUrl = this.#account.dataPostURL
    pageLoadUrl = addToURL(pageLoadUrl, 'type', 'data')
    pageLoadUrl = addToURL(pageLoadUrl, 'd', compressData(payload, this.#logger))
    this.dispatcher.fireRequest(pageLoadUrl)
    // set in localstorage
    this.#instanceManager.storage.save(WEBPUSH_LS_KEY, 'ok')
  }

  processEvent (data) {
    this.#addToLocalEventMap(data.evtName)
    data = this.addSystemDataToObject(data, undefined)
    this.addFlags(data)
    data[CAMP_COOKIE_NAME] = getCampaignObjForLc(this.#instanceManager.storage)
    const compressedData = compressData(JSON.stringify(data), this.#logger)
    let pageLoadUrl = this.#account.dataPostURL
    pageLoadUrl = addToURL(pageLoadUrl, 'type', EVT_PUSH)
    pageLoadUrl = addToURL(pageLoadUrl, 'd', compressedData)

    this.saveAndFireRequest(pageLoadUrl, this.#instanceManager.state.blockRequest, false, data.evtName)
  }

  #addToLocalEventMap (evtName) {
    if (this.#instanceManager.storage._isLocalStorageSupported()) {
      if (typeof this.#instanceManager.state.globalEventsMap === 'undefined') {
        this.#instanceManager.state.globalEventsMap = this.#instanceManager.storage.readFromLSorCookie(EV_COOKIE)
        if (typeof this.#instanceManager.state.globalEventsMap === 'undefined') {
          this.#instanceManager.state.globalEventsMap = {}
        }
      }

      const nowTs = getNow()
      let evtDetail = this.#instanceManager.state.globalEventsMap[evtName]
      if (typeof evtDetail !== 'undefined') {
        evtDetail[2] = nowTs
        evtDetail[0]++
      } else {
        evtDetail = []
        evtDetail.push(1)
        evtDetail.push(nowTs)
        evtDetail.push(nowTs)
      }
      this.#instanceManager.state.globalEventsMap[evtName] = evtDetail
      this.#instanceManager.storage.saveToLSorCookie(EV_COOKIE, this.#instanceManager.state.globalEventsMap)
    }
  }

  post (url, body) {
    return fetch(url, {
      method: 'post',
      headers: { 'Content-Type': 'application/json' },
      body: body
    })
      .then((response) => {
        if (response.ok) {
          return response.json()
        }
        throw response
      })
      .then((data) => {
        this.#logger.debug('Sync data successful', data)
        return data
      })
      .catch((e) => {
        this.#logger.debug('Error in syncing variables', e)
        throw e
      })
  }
}
