const parseQuery = (url) => {
  const queries = url.split('#')
    .filter(part => part.includes('?'))
    .map(part => part.slice(part.indexOf('?') + 1))
  return new URLSearchParams(queries.join('&'))
}

export const getURLParams = (url) => {
  const urlParams = {}
  parseQuery(url).forEach((value, key) => {
    urlParams[key] = value
  })
  return urlParams
}

export const getURLParam = (url, param) => {
  if (url === '' || param === '') return ''
  return parseQuery(url).get(param) || ''
}

export const getDomain = (url) => {
  if (url === '') return ''
  var a = document.createElement('a')
  a.href = url
  return a.hostname
}

export const addToURL = (url, k, v) => {
  return url + '&' + k + '=' + encodeURIComponent(v)
}

export const getHostName = () => {
  return window.location.hostname
}
