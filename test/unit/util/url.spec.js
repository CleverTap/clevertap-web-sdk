import {
  addToURL,
  getDomain,
  getHostName,
  getURLParams,
  getURLParam
} from '../../../src/util/url'

describe('util/url', function () {
  describe('get url params', () => {
    test('should return empty object when url has no query params', () => {
      const url = 'www.example.com/test'
      const urlParams = getURLParams(url)
      expect(urlParams).toMatchObject({})
    })

    test('should return urlParams as key value', () => {
      const url = 'www.example.com/test?foo=abc&bar=test+user'
      const urlParams = getURLParams(url)
      const expectedObject = {
        foo: 'abc',
        bar: 'test user'
      }
      expect(urlParams).toMatchObject(expectedObject)
    })

    test.each([
      ['a fragment after the query', '/?utm_source=email#details', { utm_source: 'email' }],
      ['a hash route', '/#/route?utm_source=email', { utm_source: 'email' }],
      ['a hashbang route', '/#!/route?utm_source=email', { utm_source: 'email' }],
      ['a hash without a route', '/#promo?utm_source=email', { utm_source: 'email' }],
      ['a fragment after a hash route', '/#/route?utm_source=email#details', { utm_source: 'email' }],
      ['a query before and inside the hash', '/?gclid=X#/route?utm_source=Y&foo=1', { gclid: 'X', utm_source: 'Y', foo: '1' }],
      ['the same param before and inside the hash', '/?foo=a#/route?foo=b', { foo: 'a' }],
      ['the same param later in the hash', '/?foo=a#/route?bar=1&foo=b', { foo: 'a', bar: '1' }],
      ['a conflicting tracking exclusion in the hash', '/?e=a&wzrk_ex=0#/route?wzrk_ex=1', { e: 'a', wzrk_ex: '0' }],
      ['a conflicting email in the hash', '/?e=a&p=P#/route?e=b', { e: 'a', p: 'P' }],
      ['a conflicting page type in the hash', '/?e=a&page_type=group#/route?page_type=global', { e: 'a', page_type: 'group' }],
      ['a repeated param', '/?foo=a&foo=b', { foo: 'b' }],
      ['a fragment without a query', '/#utm_source=email', {}],
      ['an encoded hash in a value', '/?foo=a%23b', { foo: 'a#b' }],
      ['malformed encoding', '/?foo=100%+off%20now', { foo: '100% off now' }]
    ])('should handle %s', (_, path, expected) => {
      expect(getURLParams(`https://example.com${path}`)).toEqual(expected)
    })
  })

  describe('get url param', () => {
    test('should return empty string when url is empty string', () => {
      const param = getURLParam('', 'foo')
      expect(param).toBe('')
    })

    test.each([['foo', 'abc'], ['bar', 'test user']])('should return urlParam for given param name', (param, expectedValue) => {
      const url = 'www.example.com/test?foo=abc&bar=test+user'
      const value = getURLParam(url, param)
      expect(value).toBe(expectedValue)
    })

    test('should match the complete parameter name', () => {
      const value = getURLParam('?wzrk_rn=9&rn=3', 'rn')
      expect(value).toBe('3')
    })

    test.each([
      ['a fragment after the query', '?foo=abc#details', 'abc'],
      ['a hash route', '/#/route?foo=abc#details', 'abc'],
      ['the same param before and inside the hash', '/?foo=a#/route?foo=b', 'a'],
      ['a repeated param', '?foo=a&foo=b', 'b'],
      ['a missing param', '?bar=abc', '']
    ])('should handle %s', (_, url, expected) => {
      expect(getURLParam(url, 'foo')).toBe(expected)
    })
  })

  describe('repeated params', () => {
    test.each([
      ['twice in the normal query', '/?foo=a&foo=b', 'b'],
      ['twice in the hash query', '/#/route?foo=a&foo=b', 'b'],
      ['twice in the normal query and once in the hash', '/?foo=a&foo=b#/route?foo=c', 'b'],
      ['once in the normal query and twice in the hash', '/?foo=a#/route?foo=b&foo=c', 'a'],
      ['twice in both', '/?foo=a&foo=b#/route?foo=c&foo=d', 'b'],
      ['twice in the normal query with a fragment', '/?foo=a&foo=b#details', 'b'],
      ['with an empty last value', '/?foo=a&foo=', '']
    ])('should return the same value from both functions when a param is %s', (_, path, expected) => {
      const url = `https://example.com${path}`
      expect(getURLParams(url).foo).toBe(expected)
      expect(getURLParam(url, 'foo')).toBe(expected)
    })
  })

  describe('get domain', () => {
    test('should return empty string when url is empty string', () => {
      const domain = getDomain('')
      expect(domain).toBe('')
    })

    test('should return doamin for given url', () => {
      const domain = getDomain('www.example.com/test/path')
      expect(domain).toBe('www.example.com')
    })
  })

  test('should add given key value pair as query params to url', () => {
    const url = getHostName() + '/?test=test'
    const newUrl = addToURL(url, 'foo', 'abc')
    expect(newUrl).toBe(`${url}&foo=abc`)
  })
})
