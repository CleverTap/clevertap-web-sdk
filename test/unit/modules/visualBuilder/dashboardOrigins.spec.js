import {
  DASHBOARD_ORIGIN_PATTERN,
  isDashboardOrigin,
  isAllowedMessageOrigin,
  getOpenerTargetOrigin,
  postMessageToOpener
} from '../../../../src/modules/visualBuilder/dashboardOrigins'

const originalReferrer = Object.getOwnPropertyDescriptor(document, 'referrer')

const setReferrer = (value) => {
  Object.defineProperty(document, 'referrer', { value, configurable: true })
}

const restoreReferrer = () => {
  if (originalReferrer) {
    Object.defineProperty(document, 'referrer', originalReferrer)
  } else {
    delete document.referrer
  }
}

const withPageOrigin = (origin, fn) => {
  const descriptor = Object.getOwnPropertyDescriptor(window, 'location')
  delete window.location
  window.location = { origin }
  try {
    fn()
  } finally {
    Object.defineProperty(window, 'location', descriptor)
  }
}

const setSearch = (search) => window.history.replaceState({}, '', `/page${search}`)

describe('visualBuilder/dashboardOrigins', () => {
  afterEach(() => {
    restoreReferrer()
    window.history.replaceState({}, '', '/')
  })

  describe('isDashboardOrigin', () => {
    test.each([
      'https://dashboard.clevertap.com',
      'https://eu1.dashboard.clevertap.com',
      'https://us1.dashboard.clevertap.com',
      'https://mec2.dashboard.clevertap.com',
      'https://i1.dashboard.clevertap.com',
      'https://demo.dashboard.clevertap.com',
      'https://sk1-dashboard-staging-4.dashboard.clevertap.com',
      'https://sk1-dashboard-staging-37.dashboard.clevertap.com',
      'https://eu1-dashboard-staging-1.dashboard.clevertap.com',
      'https://in1-dashboard-staging-11.dashboard.clevertap.com',
      'https://wus2.dashboard.clevertap-az.com',
      'https://dashboard.clevertap-az.com',
      'https://j1.dashboard.clevertap-jio.in',
      'https://eu1.dashboard.clevertap.com:443',
      'https://EU1.Dashboard.CleverTap.com'
    ])('accepts %s', (origin) => {
      expect(isDashboardOrigin(origin)).toBe(true)
    })

    test.each([
      'http://eu1.dashboard.clevertap.com',
      'http://localhost:8083',
      'https://eu1.dashboard.clevertap.com:8443',
      'https://evildashboard.clevertap.com',
      'https://a.b.dashboard.clevertap.com',
      'https://eu1.dashboard.clevertap.com.evil.com',
      'https://dashboard.clevertap.com.evil.com',
      'https://eu1.dashboard.clevertap-az.com.evil.com',
      'https://dashboard.clevertap-jio.in.evil.com',
      'https://dashboard.clevertap.io',
      'https://evil.com',
      'https://clevertap.com',
      'null',
      '',
      undefined,
      null,
      '*'
    ])('rejects %s', (origin) => {
      expect(isDashboardOrigin(origin)).toBe(false)
    })

    test('the pattern is anchored at both ends', () => {
      expect(DASHBOARD_ORIGIN_PATTERN.test('xhttps://dashboard.clevertap.com')).toBe(false)
      expect(DASHBOARD_ORIGIN_PATTERN.test('https://dashboard.clevertap.com/')).toBe(false)
    })
  })

  describe('isAllowedMessageOrigin', () => {
    test('accepts dashboard origins on every dashboard domain', () => {
      expect(isAllowedMessageOrigin('https://in1.dashboard.clevertap.com')).toBe(true)
      expect(isAllowedMessageOrigin('https://wus2.dashboard.clevertap-az.com')).toBe(true)
      expect(isAllowedMessageOrigin('https://j1.dashboard.clevertap-jio.in')).toBe(true)
    })

    test('rejects the page origin unless allowSelf is set', () => {
      expect(isAllowedMessageOrigin(window.location.origin)).toBe(false)
      expect(isAllowedMessageOrigin(window.location.origin, { allowSelf: true })).toBe(true)
    })

    test('never treats an opaque (null) origin as the page origin', () => {
      withPageOrigin('null', () => {
        expect(isAllowedMessageOrigin('null', { allowSelf: true })).toBe(false)
      })
    })

    test('allowSelf only matches the exact page origin', () => {
      const { protocol, host } = window.location
      expect(isAllowedMessageOrigin(`${protocol}//sub.${host}`, { allowSelf: true })).toBe(false)
      expect(isAllowedMessageOrigin(`${protocol}//evil${host}`, { allowSelf: true })).toBe(false)
      expect(isAllowedMessageOrigin('https://evil.com', { allowSelf: true })).toBe(false)
    })
  })

  describe('getOpenerTargetOrigin', () => {
    test('uses the origin of a dashboard referrer', () => {
      setReferrer('https://mec2.dashboard.clevertap.com/123/campaigns/edit?x=1')
      expect(getOpenerTargetOrigin()).toBe('https://mec2.dashboard.clevertap.com')
    })

    test('returns null for a non-dashboard or missing referrer', () => {
      setReferrer('https://evil.com/')
      expect(getOpenerTargetOrigin()).toBeNull()
      setReferrer('')
      expect(getOpenerTargetOrigin()).toBeNull()
      setReferrer('not a url')
      expect(getOpenerTargetOrigin()).toBeNull()
    })

    test('with allowSelf, falls back to the page origin instead of a foreign referrer', () => {
      setReferrer('https://evil.com/')
      expect(getOpenerTargetOrigin({ allowSelf: true })).toBe(window.location.origin)
      setReferrer('')
      expect(getOpenerTargetOrigin({ allowSelf: true })).toBe(window.location.origin)
    })

    test('with allowSelf, still prefers a dashboard referrer', () => {
      setReferrer('https://eu1.dashboard.clevertap.com/')
      expect(getOpenerTargetOrigin({ allowSelf: true })).toBe('https://eu1.dashboard.clevertap.com')
    })

    test('prefers ?ctOrigin over the referrer', () => {
      setReferrer('https://eu1.dashboard.clevertap.com/')
      setSearch('?ctOrigin=' + encodeURIComponent('https://wus2.dashboard.clevertap-az.com'))
      expect(getOpenerTargetOrigin()).toBe('https://wus2.dashboard.clevertap-az.com')
    })

    test('uses ?ctOrigin when the dashboard sent no referrer', () => {
      setReferrer('')
      setSearch('?ctOrigin=https%3A%2F%2Fin1.dashboard.clevertap.com')
      expect(getOpenerTargetOrigin()).toBe('https://in1.dashboard.clevertap.com')
    })

    test('a non-dashboard ?ctOrigin is not replaced by the referrer', () => {
      setReferrer('https://eu1.dashboard.clevertap.com/')
      setSearch('?ctOrigin=' + encodeURIComponent('https://evil.com'))
      expect(getOpenerTargetOrigin()).toBeNull()
      expect(getOpenerTargetOrigin({ allowSelf: true })).toBe(window.location.origin)
    })

    test('ignores ctOrigin in the fragment', () => {
      setReferrer('')
      window.history.replaceState({}, '', '/page#ctOrigin=' + encodeURIComponent('https://eu1.dashboard.clevertap.com'))
      expect(getOpenerTargetOrigin()).toBeNull()
    })

    test('never falls back to an opaque page origin', () => {
      setReferrer('')
      withPageOrigin('null', () => {
        expect(getOpenerTargetOrigin({ allowSelf: true })).toBeNull()
      })
    })
  })

  describe('postMessageToOpener', () => {
    test('posts once, to the dashboard referrer origin, never to *', () => {
      setReferrer('https://j1.dashboard.clevertap-jio.in/abc')
      const target = { postMessage: jest.fn() }
      expect(postMessageToOpener(target, 'ready')).toBe(true)
      expect(target.postMessage).toHaveBeenCalledTimes(1)
      expect(target.postMessage).toHaveBeenCalledWith('ready', 'https://j1.dashboard.clevertap-jio.in')
    })

    test('posts nothing when the opener origin is not allowed', () => {
      setReferrer('https://evil.com/')
      const target = { postMessage: jest.fn() }
      const logger = { debug: jest.fn() }
      expect(postMessageToOpener(target, 'ready', { logger })).toBe(false)
      expect(target.postMessage).not.toHaveBeenCalled()
      expect(logger.debug).toHaveBeenCalled()
    })

    test('returns false instead of throwing when postMessage throws', () => {
      setReferrer('https://eu1.dashboard.clevertap.com/')
      const target = { postMessage: jest.fn(() => { throw new Error('boom') }) }
      expect(postMessageToOpener(target, 'ready')).toBe(false)
    })

    test('does nothing without a target window', () => {
      expect(postMessageToOpener(null, 'ready')).toBe(false)
      expect(postMessageToOpener({}, 'ready')).toBe(false)
    })
  })
})
