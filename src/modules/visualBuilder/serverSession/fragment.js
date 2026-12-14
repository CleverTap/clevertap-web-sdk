import { WVE_FRAGMENT_KEYS, WVE_QUERY_PARAMS } from '../builder_constants'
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
 * Server-session preview URL for `siteUrl`: `?ctActionMode=ctPreviewV2#ctPreview=<fragment>`.
 * Same shape the dashboard builds, so `ctPreviewV2` has a single input format.
 */
export function buildPreviewUrl (siteUrl, fragment) {
  const url = new URL(sanitizeEditorSiteUrl(siteUrl))
  const originalHash = url.hash.replace(/^#/, '')
  url.searchParams.set('ctActionMode', WVE_QUERY_PARAMS.PREVIEW_V2)
  let hash = `${WVE_FRAGMENT_KEYS.CT_PREVIEW}=${encodeURIComponent(fragment)}`
  if (originalHash) {
    hash += `&${WVE_FRAGMENT_KEYS.CT_HASH}=${encodeURIComponent(originalHash)}`
  }
  url.hash = hash
  return url.toString()
}

/**
 * Puts the customer's real URL back in the address bar: drops `ctActionMode` and our fragment
 * keys and restores the original hash from `ctHash`. If the hash changed, fires `hashchange`
 * and `popstate` so a router that already ran sees the real route.
 */
export function restoreSiteUrl () {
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
  if (window.location.hash === oldHash || !window.location.hash) {
    return
  }
  try {
    window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }))
    window.dispatchEvent(new HashChangeEvent('hashchange', { oldURL, newURL: window.location.href }))
  } catch (_) {
    // ignore — very old browsers without event constructors
  }
}
