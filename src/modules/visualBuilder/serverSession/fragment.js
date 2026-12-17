import { WVE_FRAGMENT_KEYS } from '../builder_constants'
import { decompressFromBase64 } from './lzsDecompress'

/**
 * Reads a single key from the URL fragment (`#key=value&other=...`) and returns its decoded value.
 * Fragments are never sent to servers (no access logs / Referer).
 */
export function readFragmentValue (key, hash = window.location.hash) {
  if (!hash || hash === '#') {
    return null
  }
  const raw = hash.charAt(0) === '#' ? hash.slice(1) : hash
  const params = new URLSearchParams(raw)
  const value = params.get(key)
  if (value == null || value === '') {
    return null
  }
  try {
    return decodeURIComponent(value)
  } catch (_) {
    return value
  }
}

export function readEditorHandle () {
  return readFragmentValue(WVE_FRAGMENT_KEYS.CT_EDITOR)
}

export function readPreviewBlob () {
  return readFragmentValue(WVE_FRAGMENT_KEYS.CT_PREVIEW)
}

/**
 * Campaign event id from `#ctEvent=` (dashboard bootstrap). Returns a positive number or null.
 */
export function readEventId () {
  const raw = readFragmentValue(WVE_FRAGMENT_KEYS.CT_EVENT)
  if (raw == null || raw === '') {
    return null
  }
  const n = Number(raw)
  return Number.isFinite(n) && n > 0 ? n : null
}

/**
 * Recommendations from `#ctRecs=` (LZS-compressed JSON). Returns `{}` when absent/invalid.
 */
export function readRecommendations () {
  const raw = readFragmentValue(WVE_FRAGMENT_KEYS.CT_RECS)
  if (!raw) {
    return {}
  }
  try {
    const json = decompressFromBase64(raw)
    if (!json) {
      return {}
    }
    const parsed = JSON.parse(json)
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed
    }
  } catch (_) {
    // ignore malformed fragment
  }
  return {}
}

/**
 * Clears the fragment (and rewrites the current history entry).
 * Used after a terminal save / preview consume — not on editor bootstrap, so a refresh can
 * re-read `#ctEditor` / `#ctEvent` / `#ctRecs` from the address bar.
 */
export function stripFragment () {
  const { pathname, search } = window.location
  try {
    window.history.replaceState(window.history.state, '', `${pathname}${search}`)
  } catch (_) {
    // ignore — some browsers / sandboxes may block history mutation
  }
}

/**
 * URL the overlay iframe should load — the real customer page, not a builder/preview mode URL.
 * Passing `window.location.href` (or a saved detail url) that still has `ctActionMode=ctBuilderV2`
 * nests the Visual Editor inside itself.
 */
export function sanitizeEditorSiteUrl (rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return rawUrl
  }
  try {
    const url = new URL(rawUrl)
    url.searchParams.delete('ctActionMode')
    if (url.hash) {
      const raw = url.hash.charAt(0) === '#' ? url.hash.slice(1) : url.hash
      const params = new URLSearchParams(raw)
      const transportKeys = Object.values(WVE_FRAGMENT_KEYS)
      // Leave customer hashes alone (`#top`, `#/spa/route`). Only rewrite when our
      // transport keys are present — URLSearchParams would otherwise turn `#top` into `#top=`.
      if (transportKeys.some((key) => params.has(key))) {
        // `ctHash` carries the customer's original hash; put it back instead of our keys.
        const originalHash = params.get(WVE_FRAGMENT_KEYS.CT_HASH)
        transportKeys.forEach((key) => params.delete(key))
        url.hash = originalHash != null ? originalHash : params.toString()
      }
    }
    return url.toString()
  } catch (_) {
    return rawUrl
  }
}

/**
 * Puts the customer's real URL back in the address bar: drops `ctActionMode` and our fragment
 * keys and restores the original hash from `ctHash`. If the hash changed (including to empty),
 * fires `popstate` and `hashchange` so a hash router that already read our transport hash
 * moves to the real route; `replaceState` alone notifies nobody.
 * @param {{ notifyRouter?: boolean }} options - notifyRouter: false skips the events (e.g. the
 *   editor tab after save, which only cleans its URL before closing)
 */
export function restoreSiteUrl ({ notifyRouter = true } = {}) {
  const oldURL = window.location.href
  const newURL = sanitizeEditorSiteUrl(oldURL)
  if (!newURL || newURL === oldURL) {
    return
  }
  const oldHash = window.location.hash
  try {
    window.history.replaceState(window.history.state, '', newURL)
  } catch (_) {
    return
  }
  if (!notifyRouter || window.location.hash === oldHash) {
    return
  }
  try {
    window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }))
    window.dispatchEvent(new HashChangeEvent('hashchange', { oldURL, newURL: window.location.href }))
  } catch (_) {
    // ignore — very old browsers without event constructors
  }
}
