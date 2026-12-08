import { WEB_POPUP_PIP_HOST_ID } from '../../../../src/util/constants'
import { CTWebPopupPIP } from '../../../../src/util/web-popupPIP/popupPIP'

const PIP_HTML = [
  '<div class="ct-pip-overlay">',
  '<div id="ct-pip-container">',
  '<video class="ct-pip-media"></video>',
  '<button id="ct-pip-close" type="button"></button>',
  '</div></div>'
].join('')

function mountPip (pip) {
  const host = document.createElement('div')
  host.id = WEB_POPUP_PIP_HOST_ID
  document.body.appendChild(host)
  const popup = document.createElement('ct-web-popup-pip')
  host.appendChild(popup)
  popup.target = {
    wzrk_id: '1_0',
    wzrk_pivot: 'wzrk_default',
    msgContent: { html: PIP_HTML, css: '' },
    display: {
      preview: true,
      pip
    }
  }
  return popup
}

function mediaOf (popup) {
  return popup.shadowRoot.querySelector('.ct-pip-media')
}

describe('pip media click modes', () => {
  beforeAll(() => {
    if (typeof global.ResizeObserver !== 'function') {
      global.ResizeObserver = class {
        observe () {}
        unobserve () {}
        disconnect () {}
      }
    }
    if (customElements.get('ct-web-popup-pip') == null) {
      customElements.define('ct-web-popup-pip', CTWebPopupPIP)
    }
  })

  afterEach(() => {
    const host = document.getElementById(WEB_POPUP_PIP_HOST_ID)
    const close = host?.querySelector('ct-web-popup-pip')
      ?.shadowRoot?.getElementById('ct-pip-close')
    close?.click()
    host?.remove()
    jest.restoreAllMocks()
    window.history.replaceState({}, '', '/')
  })

  test('controls keeps the media from receiving clicks', () => {
    const popup = mountPip({})
    const media = mediaOf(popup)
    expect(media.style.getPropertyValue('pointer-events')).toBe('none')
  })

  test('redirect runs the open url action from a media click', () => {
    const open = jest.spyOn(window, 'open').mockImplementation(() => null)
    const popup = mountPip({
      onTap: 'redirect',
      controls: {
        drag: false,
        playPause: false,
        expandCollapse: false,
        mute: false
      },
      onClick: {
        type: 'open-web-url',
        webUrl: 'https://example.com',
        openInNewTab: true
      }
    })
    mediaOf(popup).click()
    expect(open).toHaveBeenCalledWith(
      'https://example.com',
      '_blank',
      'noopener'
    )
  })

  test('expand grows the window and does not navigate', () => {
    const open = jest.spyOn(window, 'open').mockImplementation(() => null)
    const popup = mountPip({
      onTap: 'expand',
      onClick: {
        type: 'open-web-url',
        webUrl: 'https://example.com',
        openInNewTab: true
      }
    })
    mediaOf(popup).click()
    const overlay = popup.shadowRoot.querySelector('.ct-pip-overlay')
    expect(overlay.classList.contains('ct-pip--expanded')).toBe(true)
    expect(open).not.toHaveBeenCalled()
  })

  test('an unknown onTap value keeps the controls behavior', () => {
    const popup = mountPip({ onTap: 'hover' })
    const media = mediaOf(popup)
    expect(media.style.getPropertyValue('pointer-events')).toBe('none')
  })

  test('closeOnPageSwitch removes the host when the url changes', () => {
    mountPip({ closeOnPageSwitch: true })
    window.history.pushState({}, '', '/pip-left')
    expect(document.getElementById(WEB_POPUP_PIP_HOST_ID)).toBeNull()
  })

  test('closeOnPageSwitch false leaves the pip up after a url change', () => {
    mountPip({ closeOnPageSwitch: false })
    window.history.pushState({}, '', '/pip-stay')
    expect(document.getElementById(WEB_POPUP_PIP_HOST_ID)).not.toBeNull()
  })

  test('a pip replaced by spam control does not close the next pip on a url change', () => {
    mountPip({ closeOnPageSwitch: true })
    document.getElementById(WEB_POPUP_PIP_HOST_ID).remove()
    mountPip({ closeOnPageSwitch: false })
    window.history.pushState({}, '', '/pip-replaced')
    expect(document.getElementById(WEB_POPUP_PIP_HOST_ID)).not.toBeNull()
  })
})
