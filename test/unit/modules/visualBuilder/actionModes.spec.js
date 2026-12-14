import { handleActionMode } from '../../../../src/modules/visualBuilder/pageBuilder'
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

describe('campaign preview modes post only to allowed origins', () => {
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

  test('custom HTML preview posts ready to dashboard origins only', () => {
    setUrl('/page?ctActionMode=ctCustomHtmlPreview')
    checkCustomHtmlNativeDisplayPreview(logger)

    expect(postedOrigins(opener)).toEqual([...DASHBOARD_ORIGINS])
    expect(postedOrigins(opener)).not.toContain('*')
    expect(opener.postMessage.mock.calls[0][0]).toBe('ready')
  })

  test('web popup preview posts ready to dashboard origins and the page origin', () => {
    setUrl('/page?ctActionMode=ctWebPopupPreview')
    checkWebPopupPreview()

    expect(postedOrigins(opener)).toEqual([...DASHBOARD_ORIGINS, window.location.origin])
    expect(postedOrigins(opener)).not.toContain('*')
  })

  test('web popup preview ignores the referrer when choosing the target', () => {
    Object.defineProperty(document, 'referrer', { value: 'https://evil.com/', configurable: true })
    setUrl('/page?ctActionMode=ctWebPopupPreview')
    checkWebPopupPreview()

    expect(postedOrigins(opener)).not.toContain('https://evil.com')
  })

  test('web popup preview check does not throw when there is no referrer', () => {
    Object.defineProperty(document, 'referrer', { value: '', configurable: true })
    setUrl('/page?ctActionMode=ctBuilderV2')
    expect(() => checkWebPopupPreview()).not.toThrow()
  })
})
