import { WZRK_L_MAX_AGE_SECONDS, WZRK_L_MAX_SIZE_BYTES } from './constants'
import { getNow } from './datetime'
import { getURLParam } from './url'

/**
 * Resolve the epoch-seconds timestamp for a WZRK_L backup entry.
 * Prefers entry.ts; falls back to &i= in the request URL; else 0 (oldest).
 * @param {{ q?: string, ts?: number }} entry
 * @returns {number}
 */
export const getBackupEntryTs = (entry) => {
  if (entry == null) {
    return 0
  }
  if (typeof entry.ts === 'number' && !isNaN(entry.ts)) {
    return entry.ts
  }
  if (typeof entry.q === 'string' && entry.q.length > 0) {
    const iParam = getURLParam(entry.q, 'i')
    if (iParam !== '') {
      const parsed = parseInt(iParam, 10)
      if (!isNaN(parsed)) {
        return parsed
      }
    }
  }
  return 0
}

/**
 * Key for a backup entry written by an older SDK, which stores no eid: derived from its rn and request time,
 * so every tab that replays it locks the same name.
 * @param {string|number} rn
 * @param {{ q?: string }} entry
 * @returns {string}
 */
export const getLegacyBackupKey = (rn, entry) => 'legacy-' + rn + '-' + getURLParam(entry && entry.q, 'i')

/**
 * Whether the entry now stored at rn is a different event from eventKey (rn is only unique per tab).
 * Entries without an eid are compared by their derived legacy key when eventKey is one.
 * @param {{ q?: string, eid?: string }} entry
 * @param {string|number} rn
 * @param {string} eventKey
 * @returns {boolean}
 */
export const isOtherBackupEvent = (entry, rn, eventKey) => {
  if (!entry) {
    return false
  }
  if (entry.eid) {
    return entry.eid !== eventKey
  }
  return typeof eventKey === 'string' && eventKey.indexOf('legacy-') === 0 && getLegacyBackupKey(rn, entry) !== eventKey
}

/**
 * Size of the string that would be written to localStorage for WZRK_L
 * (encodeURIComponent(JSON.stringify(...)) as used by saveToLSorCookie).
 * @param {object} backupMap
 * @returns {number}
 */
export const getWZRK_LStoredSize = (backupMap) => {
  if (backupMap == null) {
    return 0
  }
  return encodeURIComponent(JSON.stringify(backupMap)).length
}

/**
 * Drop backups older than max age, then evict oldest until under size cap.
 * Mutates backupMap in place (same pattern as removeBackup).
 *
 * @param {object} backupMap
 * @param {{ debug?: Function }} logger
 * @param {{ now?: number, maxAgeSeconds?: number, maxSizeBytes?: number }} [options]
 * @returns {object} the same backupMap reference
 */
export const pruneBackupMap = (backupMap, logger, options = {}) => {
  if (backupMap == null || typeof backupMap !== 'object') {
    return backupMap
  }

  const now = typeof options.now === 'number' ? options.now : getNow()
  const maxAgeSeconds = typeof options.maxAgeSeconds === 'number'
    ? options.maxAgeSeconds
    : WZRK_L_MAX_AGE_SECONDS
  const maxSizeBytes = typeof options.maxSizeBytes === 'number'
    ? options.maxSizeBytes
    : WZRK_L_MAX_SIZE_BYTES

  let ageDropped = 0
  let sizeDropped = 0

  for (const reqNo in backupMap) {
    if (!Object.prototype.hasOwnProperty.call(backupMap, reqNo)) {
      continue
    }
    const ts = getBackupEntryTs(backupMap[reqNo])
    if (now - ts > maxAgeSeconds) {
      delete backupMap[reqNo]
      ageDropped++
    }
  }

  let currentSize = getWZRK_LStoredSize(backupMap)
  if (currentSize > maxSizeBytes) {
    // Sort eviction order once (oldest ts first; same-ts tie-break by lower reqNo),
    // then subtract each removed pair's encoded contribution instead of re-serializing.
    const evictionOrder = []
    for (const reqNo in backupMap) {
      if (!Object.prototype.hasOwnProperty.call(backupMap, reqNo)) {
        continue
      }
      const ts = getBackupEntryTs(backupMap[reqNo])
      const numericReqNo = parseInt(reqNo, 10)
      const reqNoRank = isNaN(numericReqNo) ? Infinity : numericReqNo
      evictionOrder.push({ reqNo, ts, reqNoRank })
    }
    evictionOrder.sort((a, b) => {
      if (a.ts !== b.ts) {
        return a.ts - b.ts
      }
      return a.reqNoRank - b.reqNoRank
    })

    let keyCount = evictionOrder.length
    for (let i = 0; i < evictionOrder.length && currentSize > maxSizeBytes; i++) {
      const { reqNo } = evictionOrder[i]
      const entry = backupMap[reqNo]
      if (entry === undefined) {
        continue
      }
      // encodeURIComponent is compositional, so pair + optional comma matches
      // the size drop from removing one key in JSON.stringify(backupMap).
      const pairJson = `${JSON.stringify(reqNo)}:${JSON.stringify(entry)}`
      let contribution = encodeURIComponent(pairJson).length
      if (keyCount > 1) {
        contribution += encodeURIComponent(',').length
      }
      delete backupMap[reqNo]
      currentSize -= contribution
      keyCount--
      sizeDropped++
    }
  }

  if ((ageDropped > 0 || sizeDropped > 0) && logger && typeof logger.debug === 'function') {
    logger.debug(
      `WZRK_L prune: dropped ${ageDropped} age-expired and ${sizeDropped} size-evicted backup(s)`
    )
  }

  return backupMap
}
