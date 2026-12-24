const getQueries = (url) => url.split('#')
  .filter(part => part.includes('?'))
  .map(part => part.slice(part.indexOf('?') + 1))

export const getURLParams = (url) => {
  const urlParams = {}
  // The query before the '#' is read last, so it wins when both have the same param
  getQueries(url).reverse().forEach(query => {
    new URLSearchParams(query).forEach((value, key) => {
      urlParams[key] = value
    })
  })
  return urlParams
}

export const getURLParam = (url, param) => {
  if (url === '' || param === '') return ''
  return getURLParams(url)[param] || ''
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
