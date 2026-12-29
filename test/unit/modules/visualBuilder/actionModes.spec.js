import { handleActionMode } from '../../../../src/modules/visualBuilder/pageBuilder'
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

describe('Visual Editor action modes', () => {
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

  test('ctBuilderV2 starts a server session with the account', () => {
    const account = { id: 'ACC' }
    setUrl('/page?ctActionMode=ctBuilderV2')
    handleActionMode(logger, account)

    expect(serverSession.startServerSessionBuilder).toHaveBeenCalledWith(
      expect.objectContaining({ account, logger, initialiseCTBuilder: expect.any(Function) })
    )
    expect(opener.postMessage).not.toHaveBeenCalled()
  })

  test('ctPreviewV2 starts a server-session preview with the account', () => {
    const account = { id: 'ACC' }
    setUrl('/page?ctActionMode=ctPreviewV2')
    handleActionMode(logger, account)

    expect(serverSession.startServerSessionPreview).toHaveBeenCalledWith(
      expect.objectContaining({ account, logger, renderVisualBuilder: expect.any(Function) })
    )
    expect(opener.postMessage).not.toHaveBeenCalled()
  })

  test('accepts an accountId string', () => {
    setUrl('/page?ctActionMode=ctBuilderV2')
    handleActionMode(logger, 'ACC')

    expect(serverSession.startServerSessionBuilder).toHaveBeenCalledWith(
      expect.objectContaining({ account: { id: 'ACC' } })
    )
  })

  test('logs a server-session start failure', () => {
    const err = new Error('boom')
    serverSession.startServerSessionBuilder.mockImplementationOnce(() => Promise.reject(err))
    setUrl('/page?ctActionMode=ctBuilderV2')
    handleActionMode(logger, { id: 'ACC' })

    return Promise.resolve().then(() => {
      expect(logger.error).toHaveBeenCalledWith('Visual editor server session failed to start', err)
    })
  })

  test.each(['ctBuilder', 'ctBuilderPreview', 'ctBuilderSDKCheck'])(
    'ignores the removed legacy mode %s: nothing is posted to the opener',
    (mode) => {
      setUrl(`/page?foo=secret&ctActionMode=${mode}`)
      handleActionMode(logger, { id: 'ACC' })

      expect(opener.postMessage).not.toHaveBeenCalled()
      expect(addListenerSpy).not.toHaveBeenCalledWith('message', expect.anything(), expect.anything())
      expect(serverSession.startServerSessionBuilder).not.toHaveBeenCalled()
      expect(serverSession.startServerSessionPreview).not.toHaveBeenCalled()
    }
  )

  test('does nothing without ctActionMode', () => {
    setUrl('/page?foo=bar')
    handleActionMode(logger, { id: 'ACC' })

    expect(opener.postMessage).not.toHaveBeenCalled()
    expect(serverSession.startServerSessionBuilder).not.toHaveBeenCalled()
    expect(serverSession.startServerSessionPreview).not.toHaveBeenCalled()
  })
})

describe('campaign preview modes post ready only to the dashboard opener', () => {
  let opener
  const originalReferrer = Object.getOwnPropertyDescriptor(document, 'referrer')

  beforeEach(() => {
    opener = { postMessage: jest.fn() }
    setOpener(opener)
  })

  afterEach(() => {
    setOpener(null)
    setUrl('/')
    if (originalReferrer) {
      Object.defineProperty(document, 'referrer', originalReferrer)
    } else {
      delete document.referrer
    }
  })

  const setReferrer = (value) => {
    Object.defineProperty(document, 'referrer', { value, configurable: true })
  }

  test('custom HTML preview posts ready to the dashboard opener only', () => {
    setReferrer('https://mec2.dashboard.clevertap.com/123/campaigns')
    setUrl('/page?ctActionMode=ctCustomHtmlPreview')
    checkCustomHtmlNativeDisplayPreview(logger)

    expect(opener.postMessage).toHaveBeenCalledTimes(1)
    expect(opener.postMessage).toHaveBeenCalledWith('ready', 'https://mec2.dashboard.clevertap.com')
  })

  test('custom HTML preview works for the az and jio dashboard domains', () => {
    ['https://wus2.dashboard.clevertap-az.com', 'https://j1.dashboard.clevertap-jio.in'].forEach((origin) => {
      opener.postMessage.mockClear()
      setReferrer(origin + '/x')
      setUrl('/page?ctActionMode=ctCustomHtmlPreview')
      checkCustomHtmlNativeDisplayPreview(logger)
      expect(opener.postMessage).toHaveBeenCalledWith('ready', origin)
    })
  })

  test('custom HTML preview uses ?ctOrigin when the dashboard sends no referrer', () => {
    setReferrer('')
    setUrl('/page?ctActionMode=ctCustomHtmlPreview&ctOrigin=' + encodeURIComponent('https://j1.dashboard.clevertap-jio.in'))
    checkCustomHtmlNativeDisplayPreview(logger)

    expect(opener.postMessage).toHaveBeenCalledTimes(1)
    expect(opener.postMessage).toHaveBeenCalledWith('ready', 'https://j1.dashboard.clevertap-jio.in')
  })

  test('web popup preview uses ?ctOrigin when the dashboard sends no referrer', () => {
    setReferrer('')
    setUrl('/page?ctActionMode=ctWebPopupPreview&ctOrigin=' + encodeURIComponent('https://eu1.dashboard.clevertap.com'))
    checkWebPopupPreview()

    expect(opener.postMessage).toHaveBeenCalledWith('ready', 'https://eu1.dashboard.clevertap.com')
  })

  test('custom HTML preview leaves a customer hash route alone', () => {
    setReferrer('')
    setUrl('/page?ctActionMode=ctCustomHtmlPreview&ctOrigin=' + encodeURIComponent('https://eu1.dashboard.clevertap.com') + '#/home')
    checkCustomHtmlNativeDisplayPreview(logger)

    expect(opener.postMessage).toHaveBeenCalledWith('ready', 'https://eu1.dashboard.clevertap.com')
    expect(window.location.hash).toBe('#/home')
  })

  describe('incoming preview payload', () => {
    const payload = JSON.stringify({ inapp_notifs: [{ msgContent: { templateType: 'none', type: 0 } }] })
    let parseSpy
    let otherFrame

    beforeEach(() => {
      setOpener(window)
      parseSpy = jest.spyOn(JSON, 'parse')
      otherFrame = document.createElement('iframe')
      document.body.appendChild(otherFrame)
    })

    afterEach(() => {
      parseSpy.mockRestore()
      otherFrame.remove()
    })

    const send = (source, origin = 'https://eu1.dashboard.clevertap.com') => {
      window.dispatchEvent(new MessageEvent('message', { data: payload, origin, source }))
    }

    test.each([
      ['custom HTML', '/page?ctActionMode=ctCustomHtmlPreview', () => checkCustomHtmlNativeDisplayPreview(logger)],
      ['web popup', '/page?ctActionMode=ctWebPopupPreview', () => checkWebPopupPreview()]
    ])('%s preview only reads messages from the opener', (_name, url, start) => {
      setUrl(url)
      start()
      parseSpy.mockClear()

      send(otherFrame.contentWindow)
      expect(parseSpy).not.toHaveBeenCalledWith(payload)

      send(window, 'https://evil.com')
      expect(parseSpy).not.toHaveBeenCalledWith(payload)

      send(window)
      expect(parseSpy).toHaveBeenCalledWith(payload)
    })
  })

  test('custom HTML preview posts nothing when the opener is not a dashboard', () => {
    setReferrer('https://evil.com/')
    setUrl('/page?ctActionMode=ctCustomHtmlPreview')
    checkCustomHtmlNativeDisplayPreview(logger)

    expect(opener.postMessage).not.toHaveBeenCalled()
  })

  test('web popup preview posts ready to the dashboard opener', () => {
    setReferrer('https://eu1-dashboard-staging-1.dashboard.clevertap.com/')
    setUrl('/page?ctActionMode=ctWebPopupPreview')
    checkWebPopupPreview()

    expect(opener.postMessage).toHaveBeenCalledTimes(1)
    expect(opener.postMessage).toHaveBeenCalledWith('ready', 'https://eu1-dashboard-staging-1.dashboard.clevertap.com')
  })

  test('web popup preview falls back to the page origin, never a foreign referrer', () => {
    setReferrer('https://evil.com/')
    setUrl('/page?ctActionMode=ctWebPopupPreview')
    checkWebPopupPreview()

    expect(opener.postMessage).toHaveBeenCalledTimes(1)
    expect(opener.postMessage).toHaveBeenCalledWith('ready', window.location.origin)
  })

  test('web popup preview does not throw when there is no referrer', () => {
    setReferrer('')
    setUrl('/page?ctActionMode=ctWebPopupPreview')
    expect(() => checkWebPopupPreview()).not.toThrow()
    // No referrer and no ctOrigin: falls back to the page's own origin.
    expect(opener.postMessage).toHaveBeenCalledWith('ready', window.location.origin)
  })

  test('web popup preview check ignores other modes without a referrer', () => {
    setReferrer('')
    setUrl('/page?ctActionMode=ctBuilderV2')
    expect(() => checkWebPopupPreview()).not.toThrow()
    expect(opener.postMessage).not.toHaveBeenCalled()
  })
})
