export const OVERLAY_PATH = 'https://web-native-display-campaign.clevertap.com/production/lib-overlay/overlay.js'
export const CSS_PATH = 'https://web-native-display-campaign.clevertap.com/production/lib-overlay/style.css'
export const WVE_CLASS = {
  FLICKER_SHOW: 'wve-anti-flicker-show',
  FLICKER_HIDE: 'wve-anti-flicker-hide',
  FLICKER_ID: 'wve-flicker-style'
}
export const WVE_QUERY_PARAMS = {
  /** Server-session Visual Editor. The legacy `ctBuilder` opener mode is no longer supported. */
  BUILDER_V2: 'ctBuilderV2',
  /** Server-session preview. The legacy `ctBuilderPreview` opener mode is no longer supported. */
  PREVIEW_V2: 'ctPreviewV2'
}

export const WVE_FRAGMENT_KEYS = {
  CT_EDITOR: 'ctEditor',
  CT_PREVIEW: 'ctPreview',
  /** Campaign event id — used to request eventProps from LC `/editor/meta`. */
  CT_EVENT: 'ctEvent',
  /** LZS-compressed recommendations JSON from the dashboard (when present). */
  CT_RECS: 'ctRecs',
  /**
   * The customer page's own hash (e.g. `#/home`), URL-encoded. Our keys take over the
   * fragment, so the original route travels here and is put back before the page renders.
   */
  CT_HASH: 'ctHash'
}

export const WVE_EDITOR = {
  ACCOUNT_HEADER: 'X-CleverTap-Account-Id',
  /** Exposed for lib-overlay to call when `onSave` is not yet wired into a deployed overlay build. */
  BRIDGE_KEY: '__CT_VISUAL_EDITOR_V2__'
}

// Allowed postMessage origins (preview modes) live in ./dashboardOrigins.js
