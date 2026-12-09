import { handleActionMode, handleMessageEvent } from '../../../../src/modules/visualBuilder/pageBuilder'
import { DASHBOARD_ORIGINS } from '../../../../src/modules/visualBuilder/dashboardOrigins'
import { checkCustomHtmlNativeDisplayPreview } from '../../../../src/util/campaignRender/nativeDisplay'
import { checkWebPopupPreview } from '../../../../src/util/campaignRender/webPopup'
import * as serverSession from '../../../../src/modules/visualBuilder/serverSession'

jest.mock('../../../../src/modules/visualBuilder/serverSession', () => ({
  startServerSessionBuilder: jest.fn(() => Promise.resolve()),
  startServerSessionPreview: jest.fn(() => Promise.resolve())
}))

const logger = { debug: jest.fn(), error: jest.fn() }

const setUrl = (path) => window.history.replaceState({}, '', path)

const setOpener = (opener) => {
  Object.defineProperty(window, 'opener', { value: opener, configurable: true, writable: true })
}

const postedOrigins = (opener) => opener.postMessage.mock.calls.map((c) => c[1])

describe('Visual Editor action modes post only to allowed origins', () => {
  let opener
  let addListenerSpy

  beforeEach(() => {
    opener = { postMessage: jest.fn() }
    setOpener(opener)
    addListenerSpy = jest.spyOn(window, 'addEventListener')
  })

  afterEach(() => {
    addListenerSpy.mockRestore()
    setOpener(null)
    setUrl('/')
  })

  test('ctBuilder posts to dashboard origins only', () => {
    setUrl('/page?foo=bar&ctActionMode=ctBuilder')
    handleActionMode(logger, { id: 'ACC' })

    expect(postedOrigins(opener)).toEqual([...DASHBOARD_ORIGINS])
    expect(postedOrigins(opener)).not.toContain('*')
    expect(opener.postMessage.mock.calls[0][0]).toEqual({ message: 'builder', originUrl: window.location.href })
  })

  test('ctBuilderPreview also posts to the page origin (preview opened from the Visual Editor)', () => {
    setUrl('/page?ctActionMode=ctBuilderPreview')
    handleActionMode(logger, { id: 'ACC' })

    expect(postedOrigins(opener)).toEqual([...DASHBOARD_ORIGINS, window.location.origin])
    expect(postedOrigins(opener)).not.toContain('*')
  })

  test('ctBuilderSDKCheck posts version and account to dashboard origins only', () => {
    setUrl('/page?ctActionMode=ctBuilderSDKCheck')
    handleActionMode(logger, { id: 'ACC' })

    expect(postedOrigins(opener)).toEqual([...DASHBOARD_ORIGINS])
    expect(opener.postMessage.mock.calls[0][0]).toMatchObject({ message: 'SDKVersion', accountId: 'ACC' })
  })

  test('accepts the legacy accountId string for ctBuilderSDKCheck', () => {
    setUrl('/page?ctActionMode=ctBuilderSDKCheck')
    handleActionMode(logger, 'ACC')
    expect(opener.postMessage.mock.calls[0][0]).toMatchObject({ accountId: 'ACC' })
  })

  test('does nothing without an opener', () => {
    setOpener(null)
    setUrl('/page?ctActionMode=ctBuilderSDKCheck')
    expect(() => handleActionMode(logger, { id: 'ACC' })).not.toThrow()
  })

  describe('disableLegacyModes', () => {
    test.each(['ctBuilder', 'ctBuilderPreview', 'ctBuilderSDKCheck'])('ignores %s', (mode) => {
      setUrl(`/page?ctActionMode=${mode}`)
      handleActionMode(logger, { id: 'ACC' }, { disableLegacyModes: true })

      expect(opener.postMessage).not.toHaveBeenCalled()
      expect(addListenerSpy).not.toHaveBeenCalledWith('message', expect.anything(), false)
    })

    test('keeps the server-session modes working', () => {
      setUrl('/page?ctActionMode=ctBuilderV2')
      handleActionMode(logger, { id: 'ACC' }, { disableLegacyModes: true })
      expect(serverSession.startServerSessionBuilder).toHaveBeenCalled()

      setUrl('/page?ctActionMode=ctPreviewV2')
      handleActionMode(logger, { id: 'ACC' }, { disableLegacyModes: true })
      expect(serverSession.startServerSessionPreview).toHaveBeenCalled()
      expect(opener.postMessage).not.toHaveBeenCalled()
    })

    test('legacy modes stay on by default', () => {
      setUrl('/page?ctActionMode=ctBuilderSDKCheck')
      handleActionMode(logger, { id: 'ACC' })
      expect(opener.postMessage).toHaveBeenCalled()
    })
  })
})

describe('handleMessageEvent origin check', () => {
  // A 'Dashboard' message reads personalisation; a rejected origin must return before that.
  const dashboardMessage = (origin) => ({
    origin,
    data: { message: 'Dashboard', originUrl: 'https://www.example.com/page', personalisation: null }
  })

  test.each([
    'https://evil.com',
    'https://evildashboard.clevertap.com',
    'https://eu1.dashboard.clevertap.com.evil.com',
    'http://eu1.dashboard.clevertap.com'
  ])('ignores messages from %s', (origin) => {
    expect(() => handleMessageEvent(dashboardMessage(origin))).not.toThrow()
  })

  test('acts on messages from a dashboard origin', () => {
    // Passes the origin check, then fails on the null personalisation in this stub.
    expect(() => handleMessageEvent(dashboardMessage('https://eu1.dashboard.clevertap.com'))).toThrow()
  })
})

describe('campaign preview modes', () => {
  let opener

  beforeEach(() => {
    opener = { postMessage: jest.fn() }
    setOpener(opener)
  })

  afterEach(() => {
    setOpener(null)
    setUrl('/')
  })

  test('custom HTML preview posts ready to dashboard origins only', () => {
    setUrl('/page?ctActionMode=ctCustomHtmlPreview')
    checkCustomHtmlNativeDisplayPreview(logger)

    expect(postedOrigins(opener)).toEqual([...DASHBOARD_ORIGINS])
    expect(opener.postMessage.mock.calls[0][0]).toBe('ready')
  })

  test('web popup preview posts ready to dashboard origins and the page origin', () => {
    setUrl('/page?ctActionMode=ctWebPopupPreview')
    checkWebPopupPreview()

    expect(postedOrigins(opener)).toEqual([...DASHBOARD_ORIGINS, window.location.origin])
  })

  test('web popup preview check does not throw when there is no referrer', () => {
    Object.defineProperty(document, 'referrer', { value: '', configurable: true })
    setUrl('/page?ctActionMode=ctBuilderV2')
    expect(() => checkWebPopupPreview()).not.toThrow()
  })
})
