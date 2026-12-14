import {
  readFragmentValue,
  readEditorHandle,
  readPreviewBlob,
  readEventId,
  readRecommendations,
  stripFragment,
  sanitizeEditorSiteUrl,
  buildPreviewUrl,
  restoreSiteUrl
} from '../../../../src/modules/visualBuilder/serverSession/fragment'
import { encodeSdkVersion } from '../../../../src/modules/visualBuilder/serverSession/sdkVersion'
import { createEditorApi, EditorApiError, EDITOR_STATUS_MESSAGES } from '../../../../src/modules/visualBuilder/serverSession/api'
import {
  getEditorApiBase,
  buildPersonalisation,
  buildEvtMasterFromMeta,
  startServerSessionPreview,
  createPreviewOpener
} from '../../../../src/modules/visualBuilder/serverSession'
import { decompressFromBase64 } from '../../../../src/modules/visualBuilder/serverSession/lzsDecompress'
import Account from '../../../../src/modules/account'

describe('visualBuilder/serverSession', () => {
  describe('encodeSdkVersion', () => {
    test('encodes semver to comparable int', () => {
      expect(encodeSdkVersion('3.0.0')).toBe(30000)
      expect(encodeSdkVersion('1.13.1')).toBe(11301)
      expect(encodeSdkVersion('2.5.2')).toBe(20502)
    })

    test('returns 0 for invalid input', () => {
      expect(encodeSdkVersion('')).toBe(0)
      expect(encodeSdkVersion(null)).toBe(0)
      expect(encodeSdkVersion('abc')).toBe(0)
    })
  })

  describe('fragment helpers', () => {
    afterEach(() => {
      window.history.replaceState({}, '', '/?')
    })

    test('readFragmentValue decodes ctEditor handle', () => {
      window.history.replaceState({}, '', '/page#ctEditor=' + encodeURIComponent('v1.abc.sig'))
      expect(readEditorHandle()).toBe('v1.abc.sig')
      expect(readFragmentValue('ctEditor')).toBe('v1.abc.sig')
    })

    test('readPreviewBlob reads ctPreview', () => {
      window.history.replaceState({}, '', '/page#ctPreview=' + encodeURIComponent('preview-blob'))
      expect(readPreviewBlob()).toBe('preview-blob')
    })

    test('readEventId parses positive ctEvent', () => {
      window.history.replaceState({}, '', '/page#ctEditor=h&ctEvent=42')
      expect(readEventId()).toBe(42)
      window.history.replaceState({}, '', '/page#ctEditor=h&ctEvent=0')
      expect(readEventId()).toBeNull()
      window.history.replaceState({}, '', '/page#ctEditor=h')
      expect(readEventId()).toBeNull()
    })

    test('readRecommendations decompresses ctRecs LZS payload from dashboard', () => {
      // compressToBase64(JSON.stringify({ r1: { id: 1, name: 'Top' } })) via dashboard util/lzs
      const compressed = 'N4IgTgjCBcoJYBMYQDQgHYEMC2BTGIAKgPYAOIAvhUA='
      expect(JSON.parse(decompressFromBase64(compressed))).toEqual({ r1: { id: 1, name: 'Top' } })
      window.history.replaceState(
        {},
        '',
        '/page#ctEditor=h&ctRecs=' + encodeURIComponent(compressed)
      )
      expect(readRecommendations()).toEqual({ r1: { id: 1, name: 'Top' } })
    })

    test('readRecommendations returns {} when missing or invalid', () => {
      window.history.replaceState({}, '', '/page#ctEditor=h')
      expect(readRecommendations()).toEqual({})
      window.history.replaceState({}, '', '/page#ctRecs=not-valid-lzs!!!')
      expect(readRecommendations()).toEqual({})
    })

    test('stripFragment clears the hash', () => {
      window.history.replaceState({}, '', '/page?ctActionMode=ctBuilderV2#ctEditor=handle')
      stripFragment()
      expect(window.location.hash).toBe('')
      expect(window.location.search).toContain('ctActionMode=ctBuilderV2')
    })

    test('returns null when fragment key is missing', () => {
      window.history.replaceState({}, '', '/page')
      expect(readEditorHandle()).toBeNull()
      expect(readPreviewBlob()).toBeNull()
    })

    test('sanitizeEditorSiteUrl strips ctActionMode and editor fragment keys', () => {
      const dirty =
        'https://shop.example.com/page?ctActionMode=ctBuilderV2&x=1#ctEditor=h&ctEvent=7&ctRecs=abc&section=hero'
      const clean = sanitizeEditorSiteUrl(dirty)
      const parsed = new URL(clean)
      expect(parsed.searchParams.get('ctActionMode')).toBeNull()
      expect(parsed.searchParams.get('x')).toBe('1')
      expect(parsed.hash).toBe('#section=hero')
    })

    test('sanitizeEditorSiteUrl leaves a clean customer url unchanged', () => {
      expect(sanitizeEditorSiteUrl('https://shop.example.com/page?q=1#top'))
        .toBe('https://shop.example.com/page?q=1#top')
    })
  })

  describe('buildPersonalisation', () => {
    test('profile from meta; event and recommendations from dashboard bootstrap', () => {
      expect(buildPersonalisation({
        meta: { profileProps: { 1: 'Email', 2: 'Name' }, eventProps: { 5: 'Amount' } },
        eventId: 42,
        recommendations: { r1: { id: 1 } }
      })).toEqual({
        profile: ['Email', 'Name'],
        event: 42,
        recommendations: { r1: { id: 1 } }
      })
    })

    test('defaults safely when bootstrap pieces are missing', () => {
      expect(buildPersonalisation({
        meta: null,
        eventId: null,
        recommendations: {}
      })).toEqual({
        profile: [],
        event: 0,
        recommendations: {}
      })
    })
  })

  describe('buildEvtMasterFromMeta', () => {
    test('maps LC eventProps id→name into evtMaster shape for the widget', () => {
      expect(buildEvtMasterFromMeta(
        { eventProps: { 5: 'Amount', 9: 'Currency' }, profileProps: { 1: 'Email' } },
        42
      )).toEqual({
        42: {
          id: 42,
          name: '',
          drp: 0,
          props: [
            { id: 5, name: 'Amount' },
            { id: 9, name: 'Currency' }
          ]
        }
      })
    })

    test('returns empty object when eventId is missing or invalid', () => {
      expect(buildEvtMasterFromMeta({ eventProps: { 5: 'Amount' } }, null)).toEqual({})
      expect(buildEvtMasterFromMeta({ eventProps: { 5: 'Amount' } }, 0)).toEqual({})
    })

    test('returns event entry with empty props when meta has no eventProps', () => {
      expect(buildEvtMasterFromMeta({ profileProps: { 1: 'Email' } }, 7)).toEqual({
        7: { id: 7, name: '', drp: 0, props: [] }
      })
    })
  })

  describe('getEditorApiBase', () => {
    test('uses editorApiURL override when set', () => {
      const account = new Account({ id: 'WWW-WWW-WWRZ' }, 'eu1')
      account.editorApiURL = 'https://eu1.wizrocketedit.net/'
      expect(getEditorApiBase(account)).toBe('https://eu1.wizrocketedit.net')
    })

    test('falls back to dataPostURL host', () => {
      const account = new Account({ id: 'WWW-WWW-WWRZ' }, 'in1')
      expect(getEditorApiBase(account)).toBe('https://in1.clevertap-prod.com')
    })
  })

  describe('createEditorApi', () => {
    const originalFetch = global.fetch

    afterEach(() => {
      global.fetch = originalFetch
    })

    test('auth posts handle and sdkVersion with account header', () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ sessionId: 's1', details: [] })
      })
      const api = createEditorApi({
        accountId: 'WWW-WWW-WWRZ',
        apiBase: 'https://eu1.clevertap-prod.com',
        logger: { debug: jest.fn() }
      })
      return api.auth('the-handle', 30000).then((result) => {
        expect(result.sessionId).toBe('s1')
        expect(global.fetch).toHaveBeenCalledWith(
          'https://eu1.clevertap-prod.com/editor/auth',
          expect.objectContaining({
            method: 'POST',
            mode: 'cors',
            credentials: 'omit',
            headers: expect.objectContaining({
              'Content-Type': 'application/json',
              'X-CleverTap-Account-Id': 'WWW-WWW-WWRZ'
            }),
            body: JSON.stringify({ handle: 'the-handle', sdkVersion: 30000 })
          })
        )
      })
    })

    test('meta includes eventId when provided', () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ profileProps: {}, eventProps: {} })
      })
      const api = createEditorApi({
        accountId: 'acc',
        apiBase: 'https://eu1.clevertap-prod.com'
      })
      return api.meta('h', 42).then(() => {
        expect(JSON.parse(global.fetch.mock.calls[0][1].body)).toEqual({
          handle: 'h',
          eventId: 42
        })
      })
    })

    test('saveContent posts details', () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ saved: true })
      })
      const api = createEditorApi({
        accountId: 'acc',
        apiBase: 'https://eu1.clevertap-prod.com'
      })
      return api.saveContent('h', [{ url: 'https://x.com', selectorData: [] }]).then(() => {
        expect(JSON.parse(global.fetch.mock.calls[0][1].body)).toEqual({
          handle: 'h',
          details: [{ url: 'https://x.com', selectorData: [] }]
        })
      })
    })

    test('preview posts blob', () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ details: [{ url: 'https://x.com', selectorData: [] }] })
      })
      const api = createEditorApi({
        accountId: 'acc',
        apiBase: 'https://eu1.clevertap-prod.com'
      })
      return api.preview('sealed').then((res) => {
        expect(res.details).toHaveLength(1)
        expect(JSON.parse(global.fetch.mock.calls[0][1].body)).toEqual({ blob: 'sealed' })
      })
    })

    test('encodePreview posts handle and details to /editor/preview/encode', () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ fragment: 'f' })
      })
      const api = createEditorApi({ accountId: 'acc', apiBase: 'https://eu1.clevertap-prod.com' })
      return api.encodePreview('h', [{ url: 'u' }]).then((res) => {
        expect(res.fragment).toBe('f')
        expect(global.fetch.mock.calls[0][0]).toBe('https://eu1.clevertap-prod.com/editor/preview/encode')
        expect(JSON.parse(global.fetch.mock.calls[0][1].body)).toEqual({ handle: 'h', details: [{ url: 'u' }] })
      })
    })

    test('throws EditorApiError on non-OK response', () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: false,
        status: 401,
        statusText: 'Unauthorized',
        json: () => Promise.resolve({ error: 'Invalid editor session.' })
      })
      const api = createEditorApi({
        accountId: 'acc',
        apiBase: 'https://eu1.clevertap-prod.com',
        logger: { debug: jest.fn() }
      })
      return api.auth('bad', 1).then(
        () => {
          throw new Error('expected auth to reject')
        },
        (err) => {
          expect(err).toBeInstanceOf(EditorApiError)
          expect(err.status).toBe(401)
          expect(err.message).toBe('Invalid editor session.')
        }
      )
    })

    test.each([401, 403, 404, 409, 429, 503])(
      'falls back to a readable message for %i without an error body',
      (status) => {
        global.fetch = jest.fn().mockResolvedValue({
          ok: false,
          status,
          statusText: 'Status text',
          json: () => Promise.reject(new Error('not json'))
        })
        const api = createEditorApi({ accountId: 'acc', apiBase: 'https://eu1.clevertap-prod.com' })
        return api.auth('h', 30400).then(
          () => {
            throw new Error('expected auth to reject')
          },
          (err) => {
            expect(err.status).toBe(status)
            expect(err.message).toBe(EDITOR_STATUS_MESSAGES[status])
          }
        )
      }
    )

    test('reports a network failure as status 0', () => {
      global.fetch = jest.fn().mockRejectedValue(new TypeError('Failed to fetch'))
      const api = createEditorApi({ accountId: 'acc', apiBase: 'https://eu1.clevertap-prod.com' })
      return api.preview('b').then(
        () => {
          throw new Error('expected preview to reject')
        },
        (err) => {
          expect(err.status).toBe(0)
          expect(err.message).toBe(EDITOR_STATUS_MESSAGES[0])
        }
      )
    })
  })

  describe('startServerSessionPreview', () => {
    const originalFetch = global.fetch
    let alertSpy

    beforeEach(() => {
      alertSpy = jest.spyOn(window, 'alert').mockImplementation(() => {})
    })

    afterEach(() => {
      global.fetch = originalFetch
      alertSpy.mockRestore()
      window.history.replaceState({}, '', '/')
    })

    test('shows the LC error message to the user', () => {
      window.history.replaceState({}, '', '/page?ctActionMode=ctPreviewV2#ctPreview=sealed')
      global.fetch = jest.fn().mockResolvedValue({
        ok: false,
        status: 401,
        statusText: 'Unauthorized',
        json: () => Promise.resolve({ error: 'Preview link expired.' })
      })
      const logger = { debug: jest.fn(), error: jest.fn() }
      const renderVisualBuilder = jest.fn()
      return startServerSessionPreview({
        account: { id: 'acc', editorApiURL: 'https://eu1.clevertap-prod.com' },
        logger,
        renderVisualBuilder
      }).then(() => {
        expect(renderVisualBuilder).not.toHaveBeenCalled()
        expect(logger.error).toHaveBeenCalledWith('Preview link expired.')
        expect(alertSpy).toHaveBeenCalledWith('Preview link expired.')
      })
    })
  })

  describe('buildPreviewUrl', () => {
    test('builds the ctPreviewV2 URL from the editor URL', () => {
      const url = buildPreviewUrl(
        'https://shop.example.com/p?a=1&ctActionMode=ctBuilderV2#ctEditor=h&ctEvent=3',
        'se+al/ed='
      )
      expect(url).toBe('https://shop.example.com/p?a=1&ctActionMode=ctPreviewV2#ctPreview=se%2Bal%2Fed%3D')
      window.history.replaceState({}, '', '/x' + new URL(url).hash)
      expect(readPreviewBlob()).toBe('se+al/ed=')
    })

    test('carries the customer hash route as ctHash', () => {
      const url = buildPreviewUrl(
        'https://shop.example.com/p?ctActionMode=ctBuilderV2#ctEditor=h&ctHash=' + encodeURIComponent('#/home?x=1'),
        'sealed'
      )
      expect(url).toBe('https://shop.example.com/p?ctActionMode=ctPreviewV2#ctPreview=sealed&ctHash=%2Fhome%3Fx%3D1')
    })

    test('sanitizeEditorSiteUrl restores ctHash and drops our keys', () => {
      expect(sanitizeEditorSiteUrl('https://shop.example.com/?ctActionMode=ctBuilderV2#ctEditor=h&ctHash=%23%2Fhome'))
        .toBe('https://shop.example.com/#/home')
      expect(sanitizeEditorSiteUrl('https://shop.example.com/#ctEditor=h&ctHash=%2Fcart%2F1'))
        .toBe('https://shop.example.com/#/cart/1')
      expect(sanitizeEditorSiteUrl('https://shop.example.com/#ctEditor=h&ctEvent=3'))
        .toBe('https://shop.example.com/')
      expect(sanitizeEditorSiteUrl('https://shop.example.com/#/plain-route'))
        .toBe('https://shop.example.com/#/plain-route')
    })
  })

  describe('restoreSiteUrl', () => {
    afterEach(() => window.history.replaceState({}, '', '/'))

    test('puts the customer route back and notifies the router', () => {
      window.history.replaceState({}, '', '/shop?a=1&ctActionMode=ctPreviewV2#ctPreview=x&ctHash=%2Fhome')
      const onHash = jest.fn()
      const onPop = jest.fn()
      window.addEventListener('hashchange', onHash)
      window.addEventListener('popstate', onPop)
      try {
        restoreSiteUrl()
        expect(window.location.pathname + window.location.search + window.location.hash).toBe('/shop?a=1#/home')
        expect(onHash).toHaveBeenCalledTimes(1)
        expect(onPop).toHaveBeenCalledTimes(1)
      } finally {
        window.removeEventListener('hashchange', onHash)
        window.removeEventListener('popstate', onPop)
      }
    })

    test('without ctHash, clears our keys and fires no router events', () => {
      window.history.replaceState({}, '', '/shop?ctActionMode=ctPreviewV2#ctPreview=x')
      const onHash = jest.fn()
      window.addEventListener('hashchange', onHash)
      try {
        restoreSiteUrl()
        expect(window.location.search).toBe('')
        expect(window.location.hash).toBe('')
        expect(onHash).not.toHaveBeenCalled()
      } finally {
        window.removeEventListener('hashchange', onHash)
      }
    })
  })

  describe('createPreviewOpener', () => {
    const originalOpen = window.open
    let encodePreview
    let pendingTab

    beforeEach(() => {
      pendingTab = { closed: false, location: { href: '' }, close: jest.fn(), opener: {} }
      window.open = jest.fn(() => pendingTab)
      encodePreview = jest.fn(() => Promise.resolve({ fragment: 'sealed' }))
      window.history.replaceState({}, '', '/shop?ctActionMode=ctBuilderV2#ctEditor=h')
    })

    afterEach(() => {
      window.open = originalOpen
      window.history.replaceState({}, '', '/')
    })

    const opener = () => createPreviewOpener({ editorApi: { encodePreview }, handle: 'h', logger: { debug: jest.fn() } })

    test('encodes the details and opens the preview in the tab opened on click', () => {
      const details = [{ url: 'https://x.com', selectorData: [] }]
      return opener()(details).then(({ url }) => {
        expect(encodePreview).toHaveBeenCalledWith('h', details)
        expect(window.open).toHaveBeenCalledTimes(1)
        expect(window.open).toHaveBeenCalledWith('', '_blank')
        expect(pendingTab.opener).toBeNull()
        expect(url).toBe(`${window.location.origin}/shop?ctActionMode=ctPreviewV2#ctPreview=sealed`)
        expect(pendingTab.location.href).toBe(url)
      })
    })

    test('accepts { details } and an explicit page url', () => {
      return opener()({ details: [] }, { url: 'https://shop.example.com/cart' }).then(({ url }) => {
        expect(encodePreview).toHaveBeenCalledWith('h', [])
        expect(url).toBe('https://shop.example.com/cart?ctActionMode=ctPreviewV2#ctPreview=sealed')
      })
    })

    test('opens a new tab after the request when the early tab was blocked', () => {
      const lateTab = { opener: {} }
      window.open = jest.fn().mockReturnValueOnce(null).mockReturnValueOnce(lateTab)
      return opener()([]).then(({ url }) => {
        expect(window.open).toHaveBeenLastCalledWith(url, '_blank')
        expect(lateTab.opener).toBeNull()
      })
    })

    test('rejects when both tabs are blocked', () => {
      window.open = jest.fn(() => null)
      return opener()([]).then(
        () => { throw new Error('expected reject') },
        (err) => expect(err).toBeInstanceOf(EditorApiError)
      )
    })

    test('rejects and closes the early tab when LC fails', () => {
      encodePreview.mockReturnValue(Promise.reject(new EditorApiError(409, 'Session closed.')))
      return opener()([]).then(
        () => { throw new Error('expected reject') },
        (err) => {
          expect(err.status).toBe(409)
          expect(pendingTab.close).toHaveBeenCalled()
        }
      )
    })

    test('rejects when LC returns no fragment', () => {
      encodePreview.mockReturnValue(Promise.resolve({}))
      return opener()([]).then(
        () => { throw new Error('expected reject') },
        (err) => {
          expect(err).toBeInstanceOf(EditorApiError)
          expect(pendingTab.close).toHaveBeenCalled()
        }
      )
    })

    test('rejects non-array details without calling LC or opening a tab', () => {
      return opener()({ nope: true }).then(
        () => { throw new Error('expected reject') },
        (err) => {
          expect(err.status).toBe(400)
          expect(encodePreview).not.toHaveBeenCalled()
          expect(window.open).not.toHaveBeenCalled()
        }
      )
    })
  })
})
