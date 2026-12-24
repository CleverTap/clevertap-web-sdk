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
      ['the same param before and inside the hash', '/?foo=a#/route?foo=b', { foo: 'b' }],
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
      ['a repeated param', '?foo=a&foo=b', 'a'],
      ['a missing param', '?bar=abc', '']
    ])('should handle %s', (_, url, expected) => {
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
