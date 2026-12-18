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

    test('should exclude the URL fragment from query values', () => {
      expect(getURLParams('https://example.com/?utm_source=email#details')).toEqual({ utm_source: 'email' })
    })

    test('should ignore query-like text in a URL fragment', () => {
      expect(getURLParams('https://example.com/#details?utm_source=email')).toEqual({})
    })

    test('should support a query-only string and percent-encoded hashes', () => {
      expect(getURLParams('?foo=a%23b&bar=hello+world')).toEqual({ foo: 'a#b', bar: 'hello world' })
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

    test('should exclude the URL fragment from a query value', () => {
      expect(getURLParam('https://example.com/?foo=a%23b#details', 'foo')).toBe('a#b')
    })

    test('should ignore query-like text in a URL fragment or path', () => {
      expect(getURLParam('https://example.com/#details?foo=bar', 'foo')).toBe('')
      expect(getURLParam('https://example.com/path&foo=bar', 'foo')).toBe('')
    })

    test('should preserve equals signs in values and the first repeated parameter', () => {
      expect(getURLParam('?foo=a=b&foo=second', 'foo')).toBe('a=b')
    })

    test('should match the complete parameter name', () => {
      const value = getURLParam('?wzrk_rn=9&rn=3', 'rn')
      expect(value).toBe('3')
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
