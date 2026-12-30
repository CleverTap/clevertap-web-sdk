import { ACTION_TYPES } from '../constants'
import { invokeExternalJs } from '../campaignRender/utilities'

export const PIP_DRAG_CONTROL_SELECTOR =
  '#ct-pip-close, #ct-pip-expand, #ct-pip-play, #ct-pip-mute, #ct-pip-open-new'

/** Pointer capture retargets `click` to the container, so capture only once a drag has started. */
export const PIP_DRAG_THRESHOLD_PX = 4

/** If media never reaches paint-ready, show shell after this many ms. */
export const PIP_REVEAL_FALLBACK_MS = 2500

export const PIP_TEMPLATE_ENTRANCE_ANIMATION_NAME = 'ct-pip-enter'

/** Fullscreen expand: letterbox video with native aspect ratio (object-fit: contain). */
export const PIP_EXPAND_RUNTIME_CSS = `
.ct-pip-overlay.ct-pip--expanded {
  align-items: center !important;
  justify-content: center !important;
  padding: 0 !important;
  pointer-events: auto !important;
  background: rgba(0, 0, 0, 0.88);
}
.ct-pip-overlay.ct-pip--expanded .ct-pip-container {
  position: relative !important;
  max-width: none !important;
  width: 100vw !important;
  height: 100vh !important;
  display: flex !important;
  align-items: center !important;
  justify-content: center !important;
  border-radius: 0 !important;
}
.ct-pip-overlay.ct-pip--expanded .ct-pip-media {
  width: auto !important;
  height: auto !important;
  max-width: 100vw !important;
  max-height: 100vh !important;
  object-fit: contain !important;
}
`

/** Nearest anchor id -> flex placement on `.ct-pip-overlay` (row: justify = horizontal, align = vertical). */
export const PIP_ANCHOR_FLEX = {
  center: { alignItems: 'center', justifyContent: 'center' },
  'top-right': { alignItems: 'flex-start', justifyContent: 'flex-end' },
  'top-left': { alignItems: 'flex-start', justifyContent: 'flex-start' },
  'bottom-right': { alignItems: 'flex-end', justifyContent: 'flex-end' },
  'bottom-left': { alignItems: 'flex-end', justifyContent: 'flex-start' },
  top: { alignItems: 'flex-start', justifyContent: 'center' },
  bottom: { alignItems: 'flex-end', justifyContent: 'center' },
  left: { alignItems: 'center', justifyContent: 'flex-start' },
  right: { alignItems: 'center', justifyContent: 'flex-end' }
}

/**
 * `display.pip.onClick` / `display.mobile.pip.onClick` (nested payload).
 * @param {Record<string, unknown>} pipConfig — result of desktop/mobile `pip` slice
 * @returns {Record<string, unknown>}
 */
export function getPipOnClickConfig (pipConfig) {
  const oc = pipConfig?.onClick
  return oc && typeof oc === 'object' ? oc : {}
}

/** @param {Record<string, unknown>} pipConfig */
export function getPipOnClickAction (pipConfig) {
  const t = getPipOnClickConfig(pipConfig).type
  if (t != null) {
    const s = String(t).trim()
    if (s !== '') return s
  }
  const legacy = pipConfig?.onClickAction
  return legacy != null && legacy !== '' ? legacy : ''
}

/** @param {Record<string, unknown>} pipConfig */
export function getPipOnClickUrl (pipConfig, display) {
  const oc = getPipOnClickConfig(pipConfig)
  return (
    oc.webUrl ||
    oc.url ||
    pipConfig?.onClickUrl ||
    display?.onClickUrl ||
    ''
  )
}

/** Used only for {@link ACTION_TYPES.OPEN_LINK} (`url`). */
export function getPipOpenLinkUsesNewTab (pipConfig, display) {
  if (typeof pipConfig?.window === 'boolean') return pipConfig.window
  return !!display?.window
}

export const PIP_ON_TAP_CONTROLS = 'controls'
export const PIP_ON_TAP_REDIRECT = 'redirect'
export const PIP_ON_TAP_EXPAND = 'expand'

const PIP_PAGE_CHANGE_EVENT = 'ct-pip-location-change'
const PIP_CLICK_URL_CHECK_MS = 50

let historyHookInstalled = false

/**
 * `redirect` and `expand` are the only modes that change today's click behavior.
 * A missing key, `controls`, or any unknown value stays on the controls path.
 * @param {object} pipConfig
 * @returns {string}
 */
export function getPipOnTap (pipConfig) {
  const value = pipConfig?.onTap
  if (value === PIP_ON_TAP_REDIRECT || value === PIP_ON_TAP_EXPAND) {
    return value
  }
  return PIP_ON_TAP_CONTROLS
}

/** @param {object} pipConfig */
export function isPipCloseOnPageSwitch (pipConfig) {
  return pipConfig?.closeOnPageSwitch === true
}

/** @param {Record<string, unknown>} pipConfig */
export function getPipOnClickJsName (pipConfig) {
  const oc = getPipOnClickConfig(pipConfig)
  if (typeof oc.jsFunc === 'string' && oc.jsFunc) return oc.jsFunc
  if (typeof oc.js === 'string' && oc.js) return oc.js
  if (typeof oc.jsName === 'string' && oc.jsName) return oc.jsName
  if (oc.js && typeof oc.js === 'object' && oc.js?.name) return oc.js.name
  return pipConfig?.onClickJs || ''
}

function installPipHistoryHook () {
  if (historyHookInstalled) return
  if (typeof history.pushState !== 'function') return
  if (typeof history.replaceState !== 'function') return
  historyHookInstalled = true
  const pushState = history.pushState
  const replaceState = history.replaceState
  const notify = () => {
    window.dispatchEvent(new Event(PIP_PAGE_CHANGE_EVENT))
  }
  history.pushState = function (...args) {
    const before = location.href
    const result = pushState.apply(history, args)
    if (location.href !== before) notify()
    return result
  }
  history.replaceState = function (...args) {
    const before = location.href
    const result = replaceState.apply(history, args)
    if (location.href !== before) notify()
    return result
  }
}

/**
 * Fires when the document URL changes without a full reload: history API,
 * back/forward, hash routes, and a click that updates `location.href`.
 * @param {() => void} onChange
 * @returns {() => void}
 */
export function subscribePipPageChange (onChange) {
  installPipHistoryHook()
  let lastHref = location.href
  let clickTimer
  const notify = () => {
    if (location.href === lastHref) return
    lastHref = location.href
    onChange()
  }
  const onClick = () => {
    clearTimeout(clickTimer)
    clickTimer = window.setTimeout(notify, PIP_CLICK_URL_CHECK_MS)
  }
  window.addEventListener('popstate', notify)
  window.addEventListener('hashchange', notify)
  window.addEventListener(PIP_PAGE_CHANGE_EVENT, notify)
  document.addEventListener('click', onClick)
  return () => {
    clearTimeout(clickTimer)
    window.removeEventListener('popstate', notify)
    window.removeEventListener('hashchange', notify)
    window.removeEventListener(PIP_PAGE_CHANGE_EVENT, notify)
    document.removeEventListener('click', onClick)
  }
}

export function buildPipNotificationClickedPayload (msgId, pivotId, pipConfig) {
  const oc = getPipOnClickConfig(pipConfig)
  const kv = oc.kv
  const payload = { msgId, pivotId }
  if (kv && typeof kv === 'object' && Object.keys(kv).length > 0) {
    payload.kv = kv
  }
  return payload
}

function openUrlInNewTabNoopener (url) {
  window.open(url, '_blank', 'noopener')
}

function navigateOpenWebUrl (url, oc, closeTemplate) {
  const openInNewTab = oc.openInNewTab === true
  const closeOnClick = oc.closeOnClick === true
  if (openInNewTab) {
    openUrlInNewTabNoopener(url)
    if (closeOnClick) closeTemplate()
  } else {
    if (closeOnClick) closeTemplate()
    window.location.href = url
  }
}

/**
 * @param {object} params
 * @param {Record<string, unknown>} params.pipConfig — `getPipDisplayConfig()` slice
 * @param {Record<string, unknown>} params.display — `target.display`
 * @param {Record<string, unknown>} params.targetingMsgJson — campaign / `target`
 * @param {boolean} [params.preview]
 * @param {() => void} params.closeTemplate
 * @param {boolean} [params.forceNewTab] — when true, URL actions use a new tab regardless of `onClick.openInNewTab`
 */
export function runPipClickAction ({
  pipConfig,
  display,
  targetingMsgJson,
  preview,
  closeTemplate,
  forceNewTab = false
}) {
  const action = getPipOnClickAction(pipConfig)
  if (!action) return

  const fireClicked = () => {
    if (!preview) {
      window.clevertap.renderNotificationClicked(
        buildPipNotificationClickedPayload(
          targetingMsgJson.wzrk_id,
          targetingMsgJson.wzrk_pivot,
          pipConfig
        )
      )
    }
  }

  switch (action) {
    case ACTION_TYPES.OPEN_LINK: {
      const url = getPipOnClickUrl(pipConfig, display)
      if (!url) return
      fireClicked()
      if (forceNewTab || getPipOpenLinkUsesNewTab(pipConfig, display)) {
        openUrlInNewTabNoopener(url)
      } else {
        window.location.href = url
      }
      break
    }
    case ACTION_TYPES.OPEN_WEB_URL: {
      const url = getPipOnClickUrl(pipConfig, display)
      if (!url) return
      fireClicked()
      const oc = getPipOnClickConfig(pipConfig)
      navigateOpenWebUrl(
        url,
        forceNewTab ? { ...oc, openInNewTab: true } : oc,
        closeTemplate
      )
      break
    }
    case ACTION_TYPES.SOFT_PROMPT:
      fireClicked()
      window.clevertap.notifications.push({ skipDialog: true })
      break
    case ACTION_TYPES.RUN_JS: {
      const jsName = getPipOnClickJsName(pipConfig)
      if (!jsName) return
      fireClicked()
      invokeExternalJs(jsName, targetingMsgJson)
      break
    }
    default:
      break
  }
}
