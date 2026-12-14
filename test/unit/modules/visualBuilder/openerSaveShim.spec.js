import { installOpenerSaveShim } from '../../../../src/modules/visualBuilder/pageBuilder'

describe('Visual Editor opener save fallback', () => {
  const originalOpener = Object.getOwnPropertyDescriptor(window, 'opener')
  let dashboardTab

  beforeEach(() => {
    dashboardTab = { postMessage: jest.fn() }
    Object.defineProperty(window, 'opener', { value: dashboardTab, configurable: true, writable: true })
  })

  afterEach(() => {
    if (originalOpener) {
      Object.defineProperty(window, 'opener', originalOpener)
    } else {
      delete window.opener
    }
  })

  test('routes a legacy overlay save to LC instead of the dashboard tab', () => {
    const onSave = jest.fn(() => Promise.resolve())
    installOpenerSaveShim(onSave)

    const payload = { message: 'Overlay', details: [{ url: 'https://x.com' }], personalisationMeta: {} }
    window.opener.postMessage(payload, '*')

    expect(onSave).toHaveBeenCalledWith(payload)
    expect(dashboardTab.postMessage).not.toHaveBeenCalled()
  })

  test('accepts a JSON string payload', () => {
    const onSave = jest.fn(() => Promise.resolve())
    installOpenerSaveShim(onSave)
    window.opener.postMessage(JSON.stringify({ message: 'Overlay', details: [] }), '*')
    expect(onSave).toHaveBeenCalledWith({ message: 'Overlay', details: [] })
  })

  test('drops every other message instead of sending it to the dashboard tab', () => {
    const onSave = jest.fn(() => Promise.resolve())
    installOpenerSaveShim(onSave)
    window.opener.postMessage({ message: 'builder', originUrl: 'https://x.com/secret' }, '*')
    window.opener.postMessage({ message: 'Overlay', details: 'not-an-array' }, '*')
    window.opener.postMessage('not json', '*')

    expect(onSave).not.toHaveBeenCalled()
    expect(dashboardTab.postMessage).not.toHaveBeenCalled()
  })

  test('a failed save does not throw out of postMessage', () => {
    const onSave = jest.fn(() => Promise.reject(new Error('409')))
    installOpenerSaveShim(onSave)
    expect(() => window.opener.postMessage({ message: 'Overlay', details: [] }, '*')).not.toThrow()
  })
})
