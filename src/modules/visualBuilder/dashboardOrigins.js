/**
 * Origins that may talk to the SDK over window.postMessage in the campaign preview modes
 * (`ctActionMode=ctCustomHtmlPreview` / `ctWebPopupPreview`) and the web popup iframe fallback.
 *
 * Outgoing messages must never use '*': the page's full URL would go to whichever site
 * opened it. postMessage needs an exact target origin, and the opener's origin can't be
 * read across origins, so the SDK posts once to each allowed origin and the browser only
 * delivers the copy whose origin matches the real opener.
 */

const DASHBOARD_HOST = 'dashboard.clevertap.com'

const DASHBOARD_REGIONS = ['eu1', 'us1', 'in1', 'sg1', 'aps3', 'mec1', 'sk1']

const STAGING_DASHBOARD_COUNT = 32

const buildDashboardOrigins = () => {
  const origins = [
    `https://${DASHBOARD_HOST}`,
    ...DASHBOARD_REGIONS.map((region) => `https://${region}.${DASHBOARD_HOST}`)
  ]
  for (let i = 1; i <= STAGING_DASHBOARD_COUNT; i++) {
    origins.push(`https://sk1-dashboard-staging-${i}.${DASHBOARD_HOST}`)
  }
  return origins
}

export const DASHBOARD_ORIGINS = Object.freeze(buildDashboardOrigins())

/**
 * True for `https://dashboard.clevertap.com` and any `https://*.dashboard.clevertap.com`.
 * Used for incoming messages, where a pattern works and keeps new regions and staging
 * environments working without an SDK release.
 */
export const isDashboardOrigin = (origin) => {
  if (typeof origin !== 'string' || !origin) {
    return false
  }
  try {
    const { protocol, hostname } = new URL(origin)
    return protocol === 'https:' &&
      (hostname === DASHBOARD_HOST || hostname.endsWith('.' + DASHBOARD_HOST))
  } catch (e) {
    return false
  }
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
 * Posts `message` to `targetWindow` for each allowed origin, never to '*'.
 * @param {Window} targetWindow - usually window.opener
 * @param {*} message
 * @param {{ allowSelf?: boolean }} options - allowSelf: also post to the page's own origin
 */
export const postMessageToAllowedOrigins = (targetWindow, message, { allowSelf = false } = {}) => {
  if (!targetWindow || typeof targetWindow.postMessage !== 'function') {
    return
  }
  const selfOrigin = window.location.origin
  const targets = allowSelf && selfOrigin !== 'null' ? [...DASHBOARD_ORIGINS, selfOrigin] : DASHBOARD_ORIGINS
  targets.forEach((origin) => {
    try {
      targetWindow.postMessage(message, origin)
    } catch (e) {
      // A malformed origin throws; the others must still be tried.
    }
  })
}
