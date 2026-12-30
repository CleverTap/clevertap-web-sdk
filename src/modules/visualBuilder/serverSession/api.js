import { WVE_EDITOR } from '../builder_constants'
import { encodeSdkVersion } from './sdkVersion'

/**
 * Shown when an LC `/editor/*` error has no JSON `{ "error": "<message>" }` body (load balancer
 * pages, empty bodies), and always for 400 and 5xx, whose LC texts are developer-facing.
 */
export const EDITOR_STATUS_MESSAGES = {
  0: 'Network error talking to the visual editor.',
  400: 'The visual editor could not process this request. Open the editor again from the dashboard.',
  401: 'This visual editor link is invalid or has expired. Open the editor again from the dashboard.',
  403: 'The visual editor is not available for this site. Check the account and that the CleverTap Web SDK is up to date.',
  404: 'The visual editor is not enabled for this account.',
  409: 'This visual editor session is no longer open. Open the editor again from the dashboard.',
  429: 'The visual editor is busy. Please try again in a moment.',
  503: 'The visual editor is busy. Please try again in a moment.'
}

const EDITOR_SERVER_ERROR_MESSAGE = 'The visual editor is temporarily unavailable. Please try again in a moment.'

/**
 * Text to show for a failed LC response. LC's own `error` text is used for 401/403/404/409/429;
 * 400 and 5xx always get our message.
 */
export function editorErrorMessage (status, payload) {
  const generic = EDITOR_STATUS_MESSAGES[status] || (status >= 500 ? EDITOR_SERVER_ERROR_MESSAGE : '')
  if (status === 400 || status >= 500) {
    return generic
  }
  const serverText = payload && typeof payload === 'object' && typeof payload.error === 'string'
    ? payload.error
    : ''
  return serverText || generic
}

export class EditorApiError extends Error {
  constructor (status, message, body) {
    super(message || `Editor request failed (${status})`)
    this.name = 'EditorApiError'
    this.status = status
    this.body = body
  }
}

/**
 * SDK-facing Visual Editor client for LC `/editor/*` (CORS POSTs).
 * Auth is the dashboard-signed handle in the JSON body; account id is a request header.
 */
export function createEditorApi ({ accountId, apiBase, logger }) {
  const base = (apiBase || '').replace(/\/$/, '')

  function post (path, body) {
    const url = `${base}${path}`
    return fetch(url, {
      method: 'POST',
      mode: 'cors',
      credentials: 'omit',
      headers: {
        'Content-Type': 'application/json',
        [WVE_EDITOR.ACCOUNT_HEADER]: accountId
      },
      body: JSON.stringify(body)
    })
      .catch((err) => {
        logger?.debug?.('Visual editor request network error', path, err)
        throw new EditorApiError(0, EDITOR_STATUS_MESSAGES[0])
      })
      .then((response) => {
        return response.json()
          .catch(() => null)
          .then((payload) => {
            if (!response.ok) {
              const message = editorErrorMessage(response.status, payload) || response.statusText
              logger?.debug?.('Visual editor request failed', path, response.status, payload?.error || message)
              throw new EditorApiError(response.status, message, payload)
            }
            return payload
          })
      })
  }

  return {
    auth (handle, sdkVersion = encodeSdkVersion()) {
      return post('/editor/auth', { handle, sdkVersion })
    },
    saveContent (handle, details) {
      return post('/editor/content', { handle, details })
    },
    meta (handle, eventId) {
      const body = { handle }
      if (eventId != null && eventId !== '') {
        const n = Number(eventId)
        if (Number.isFinite(n)) {
          body.eventId = n
        }
      }
      return post('/editor/meta', body)
    },
    preview (blob) {
      return post('/editor/preview', { blob })
    }
  }
}
