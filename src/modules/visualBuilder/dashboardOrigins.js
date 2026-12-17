import { OPENER_ORIGIN_PARAM } from '../../util/constants'

/**
 * Origins that may talk to the SDK over window.postMessage in the campaign preview modes
 * (`ctActionMode=ctCustomHtmlPreview` / `ctWebPopupPreview`) and the web popup iframe fallback.
 *
 * Covers the bare and regional dashboards plus staging hosts on every CleverTap dashboard
 * domain, e.g. `https://dashboard.clevertap.com`, `https://eu1.dashboard.clevertap.com`,
 * `https://sk1-dashboard-staging-4.dashboard.clevertap.com`,
 * `https://<region>.dashboard.clevertap-az.com`, `https://<region>.dashboard.clevertap-jio.in`.
 * Exactly one optional label is allowed in front of `dashboard.`. https only, default port only.
 */
export const DASHBOARD_ORIGIN_PATTERN =
  /^https:\/\/([a-z0-9-]+\.)?dashboard\.(clevertap\.com|clevertap-az\.com|clevertap-jio\.in)$/

/**
 * Normalises a URL or origin string to its origin (`https://host[:port]`), or '' if invalid.
 */
const toOrigin = (value) => {
  if (typeof value !== 'string' || !value) {
    return ''
  }
  try {
    const { origin } = new URL(value)
    return origin && origin !== 'null' ? origin : ''
  } catch (e) {
    return ''
  }
}

/**
 * True for an https CleverTap dashboard origin (see DASHBOARD_ORIGIN_PATTERN).
 */
export const isDashboardOrigin = (origin) => {
  const normalised = toOrigin(origin)
  return !!normalised && DASHBOARD_ORIGIN_PATTERN.test(normalised)
}

/**
 * Whether a message from `origin` may be acted on.
 * @param {string} origin - event.origin
 * @param {{ allowSelf?: boolean }} options - allowSelf: also accept the page's own origin
 *   (web popup preview can be opened from the client's own site)
 */
export const isAllowedMessageOrigin = (origin, { allowSelf = false } = {}) => {
  if (isDashboardOrigin(origin)) {
    return true
  }
  // An opaque page origin ('null') would match every sandboxed or srcdoc frame
  return allowSelf && origin !== 'null' && origin === window.location.origin
}

/**
 * The origin to post to `window.opener`, or null if none is allowed.
 *
 * The opener's origin can't be read across origins, so it comes from:
 * 1. `?ctOrigin=<origin>` on the preview URL, set by the dashboard (its pages send no
 *    cross-origin referrer), or, only when that parameter is absent,
 * 2. `document.referrer`.
 * Either is only a hint: postMessage delivers only when the opener's real origin equals the
 * target, so a forged or stale value means the message is dropped, never leaked.
 * With allowSelf, the page's own origin is the fallback when neither gives an allowed origin.
 */
export const getOpenerTargetOrigin = ({ allowSelf = false } = {}) => {
  let hinted = null
  try {
    hinted = new URLSearchParams(window.location.search).get(OPENER_ORIGIN_PARAM)
  } catch (e) {
    hinted = null
  }
  const candidate = toOrigin(hinted != null ? hinted : document.referrer)
  if (candidate && isAllowedMessageOrigin(candidate, { allowSelf })) {
    return candidate
  }
  const selfOrigin = window.location.origin
  if (allowSelf && selfOrigin && selfOrigin !== 'null') {
    return selfOrigin
  }
  return null
}

/**
 * Posts `message` to `targetWindow` (usually window.opener) at the opener's allowed origin.
 * Never posts to '*'.
 * @param {Window} targetWindow
 * @param {*} message
 * @param {{ allowSelf?: boolean, logger?: object }} options
 * @returns {boolean} whether a message was posted
 */
export const postMessageToOpener = (targetWindow, message, { allowSelf = false, logger } = {}) => {
  if (!targetWindow || typeof targetWindow.postMessage !== 'function') {
    return false
  }
  const targetOrigin = getOpenerTargetOrigin({ allowSelf })
  if (!targetOrigin) {
    logger?.debug?.('Preview opener is not an allowed CleverTap dashboard origin; not posting')
    return false
  }
  try {
    targetWindow.postMessage(message, targetOrigin)
    return true
  } catch (e) {
    logger?.debug?.('Could not post to the preview opener', e)
    return false
  }
}
