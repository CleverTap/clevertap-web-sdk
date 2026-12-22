const decode = function (s) {
  let replacement = s.replace(/\+/g, ' ') // Regex for replacing addition symbol with a space
  try {
    replacement = decodeURIComponent(replacement)
  } catch (e) {
    // eat
  }
  return replacement
}

// The query before the '#', then the query inside the hash (hash-based routes), whichever exist
const getQueries = (url) => {
  const hashIndex = url.indexOf('#')
  const parts = hashIndex === -1 ? [url] : [url.slice(0, hashIndex), url.slice(hashIndex + 1)]
  return parts
    .filter(part => part.includes('?'))
    .map(part => part.slice(part.indexOf('?') + 1))
}

export const getURLParams = (url) => {
  const urlParams = {}
  // The query before the '#' is read last, so it wins when both have the same param
  getQueries(url).reverse().forEach(query => {
    const search = /([^&=]+)=?([^&]*)/g
    let match = search.exec(query)
    while (match) {
      urlParams[decode(match[1])] = decode(match[2])
      match = search.exec(query)
    }
  })
  return urlParams
}

export const getURLParam = (url, param) => {
  if (url === '' || param === '') return ''
  const prefix = `${param}=`
  const match = getQueries(url).join('&').split('&').find(part => part.startsWith(prefix))
  return match === undefined ? '' : decode(match.slice(prefix.length))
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
