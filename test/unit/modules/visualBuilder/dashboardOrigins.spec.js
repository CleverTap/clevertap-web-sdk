import {
  DASHBOARD_ORIGINS,
  isDashboardOrigin,
  isAllowedMessageOrigin,
  postMessageToAllowedOrigins
} from '../../../../src/modules/visualBuilder/dashboardOrigins'

describe('visualBuilder/dashboardOrigins', () => {
  describe('DASHBOARD_ORIGINS', () => {
    test('lists the bare dashboard host', () => {
      expect(DASHBOARD_ORIGINS).toContain('https://dashboard.clevertap.com')
    })

    test('lists every production region', () => {
      ['eu1', 'us1', 'in1', 'sg1', 'aps3', 'mec1', 'sk1'].forEach((region) => {
        expect(DASHBOARD_ORIGINS).toContain(`https://${region}.dashboard.clevertap.com`)
      })
    })

    test('lists sk1 staging dashboards 1 to 32', () => {
      expect(DASHBOARD_ORIGINS).toContain('https://sk1-dashboard-staging-1.dashboard.clevertap.com')
      expect(DASHBOARD_ORIGINS).toContain('https://sk1-dashboard-staging-4.dashboard.clevertap.com')
      expect(DASHBOARD_ORIGINS).toContain('https://sk1-dashboard-staging-32.dashboard.clevertap.com')
      expect(DASHBOARD_ORIGINS).not.toContain('https://sk1-dashboard-staging-33.dashboard.clevertap.com')
    })

    test('never contains a wildcard and every entry is an https dashboard origin', () => {
      expect(DASHBOARD_ORIGINS).not.toContain('*')
      DASHBOARD_ORIGINS.forEach((origin) => {
        expect(isDashboardOrigin(origin)).toBe(true)
        expect(new URL(origin).origin).toBe(origin)
      })
    })

    test('is frozen', () => {
      expect(Object.isFrozen(DASHBOARD_ORIGINS)).toBe(true)
    })
  })

  describe('isDashboardOrigin', () => {
    test.each([
      'https://eu1.dashboard.clevertap.com',
      'https://dashboard.clevertap.com',
      'https://sk1-dashboard-staging-4.dashboard.clevertap.com',
      'https://eu1.dashboard.clevertap.com:443'
    ])('accepts %s', (origin) => {
      expect(isDashboardOrigin(origin)).toBe(true)
    })

    test.each([
      'http://eu1.dashboard.clevertap.com',
      'https://evildashboard.clevertap.com',
      'https://eu1.dashboard.clevertap.com.evil.com',
      'https://dashboard.clevertap.com.evil.com',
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
  })

  describe('isAllowedMessageOrigin', () => {
    test('accepts dashboard origins', () => {
      expect(isAllowedMessageOrigin('https://in1.dashboard.clevertap.com')).toBe(true)
    })

    test('rejects the page origin unless allowSelf is set', () => {
      expect(isAllowedMessageOrigin(window.location.origin)).toBe(false)
      expect(isAllowedMessageOrigin(window.location.origin, { allowSelf: true })).toBe(true)
    })

    test('never treats an opaque (null) origin as the page origin', () => {
      const descriptor = Object.getOwnPropertyDescriptor(window, 'location')
      delete window.location
      window.location = { origin: 'null' }
      try {
        expect(isAllowedMessageOrigin('null', { allowSelf: true })).toBe(false)

        const target = { postMessage: jest.fn() }
        postMessageToAllowedOrigins(target, 'ready', { allowSelf: true })
        expect(target.postMessage.mock.calls.map((c) => c[1])).toEqual([...DASHBOARD_ORIGINS])
      } finally {
        Object.defineProperty(window, 'location', descriptor)
      }
    })

    test('allowSelf only matches the exact page origin', () => {
      const { protocol, host } = window.location
      expect(isAllowedMessageOrigin(`${protocol}//sub.${host}`, { allowSelf: true })).toBe(false)
      expect(isAllowedMessageOrigin(`${protocol}//evil${host}`, { allowSelf: true })).toBe(false)
      expect(isAllowedMessageOrigin('https://evil.com', { allowSelf: true })).toBe(false)
    })
  })

  describe('postMessageToAllowedOrigins', () => {
    test('posts once per dashboard origin and never to *', () => {
      const target = { postMessage: jest.fn() }
      postMessageToAllowedOrigins(target, { message: 'x' })

      const origins = target.postMessage.mock.calls.map((c) => c[1])
      expect(origins).toEqual([...DASHBOARD_ORIGINS])
      expect(origins).not.toContain('*')
      expect(origins).not.toContain(window.location.origin)
      target.postMessage.mock.calls.forEach((c) => expect(c[0]).toEqual({ message: 'x' }))
    })

    test('adds the page origin when allowSelf is set', () => {
      const target = { postMessage: jest.fn() }
      postMessageToAllowedOrigins(target, 'ready', { allowSelf: true })

      const origins = target.postMessage.mock.calls.map((c) => c[1])
      expect(origins).toEqual([...DASHBOARD_ORIGINS, window.location.origin])
    })

    test('keeps posting when one call throws', () => {
      const target = {
        postMessage: jest.fn().mockImplementationOnce(() => { throw new Error('bad origin') })
      }
      postMessageToAllowedOrigins(target, 'ready')
      expect(target.postMessage).toHaveBeenCalledTimes(DASHBOARD_ORIGINS.length)
    })

    test('does nothing without a target window', () => {
      expect(() => postMessageToAllowedOrigins(null, 'ready')).not.toThrow()
      expect(() => postMessageToAllowedOrigins({}, 'ready')).not.toThrow()
    })
  })
})
