const decode = function (s) {
  let replacement = s.replace(/\+/g, ' ') // Regex for replacing addition symbol with a space
  try {
    replacement = decodeURIComponent(replacement)
  } catch (e) {
    // eat
  }
  return replacement
}

const getQuery = (url) => {
  const queryIndex = url.indexOf('?')
  const fragmentIndex = url.indexOf('#')
  if (queryIndex === -1 || (fragmentIndex !== -1 && fragmentIndex < queryIndex)) return ''
  return url.slice(queryIndex + 1, fragmentIndex === -1 ? undefined : fragmentIndex)
}

export const getURLParams = (url) => {
  const urlParams = {}
  const query = getQuery(url)
  const search = /([^&=]+)=?([^&]*)/g
  let match = search.exec(query)
  while (match) {
    urlParams[decode(match[1])] = decode(match[2])
    match = search.exec(query)
  }
  return urlParams
}

export const getURLParam = (url, param) => {
  if (url === '' || param === '') return ''
  const prefix = `${param}=`
  const match = getQuery(url).split('&').find(part => part.startsWith(prefix))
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
