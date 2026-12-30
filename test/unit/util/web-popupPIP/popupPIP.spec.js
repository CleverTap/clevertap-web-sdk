import { WEB_POPUP_PIP_HOST_ID } from '../../../../src/util/constants'
import { CTWebPopupPIP } from '../../../../src/util/web-popupPIP/popupPIP'

const PIP_HTML = [
  '<div class="ct-pip-overlay">',
  '<div id="ct-pip-container">',
  '<video class="ct-pip-media"></video>',
  '<button id="ct-pip-close" type="button"></button>',
  '<button id="ct-pip-expand" type="button"></button>',
  '<button id="ct-pip-open-new" type="button"></button>',
  '</div></div>'
].join('')

function mountPip (pip, mobilePip) {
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
      pip,
      ...(mobilePip && { mobile: { pip: mobilePip } })
    }
  }
  return popup
}

function mediaOf (popup) {
  return popup.shadowRoot.querySelector('.ct-pip-media')
}

function displayOf (popup, id) {
  return popup.shadowRoot.getElementById(id).style.display
}

function firePointer (target, type, init) {
  const { pointerId = 1, isPrimary = true, ...rest } = init
  const event = new MouseEvent(type, { bubbles: true, composed: true, ...rest })
  Object.defineProperties(event, {
    pointerId: { value: pointerId },
    isPrimary: { value: isPrimary }
  })
  target.dispatchEvent(event)
}

function mountDraggablePip () {
  const popup = mountPip({ onTap: 'redirect', controls: { drag: true } })
  const container = popup.shadowRoot.getElementById('ct-pip-container')
  container.setPointerCapture = jest.fn()
  container.releasePointerCapture = jest.fn()
  return { popup, container }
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
    window.innerWidth = 1024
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

  test('expand hides the expand icon until expanded, then uses it to collapse', () => {
    const popup = mountPip({ onTap: 'expand' })
    const overlay = popup.shadowRoot.querySelector('.ct-pip-overlay')
    expect(displayOf(popup, 'ct-pip-expand')).toBe('none')

    mediaOf(popup).click()
    expect(displayOf(popup, 'ct-pip-expand')).toBe('')

    popup.shadowRoot.getElementById('ct-pip-expand').click()
    expect(overlay.classList.contains('ct-pip--expanded')).toBe(false)
    expect(displayOf(popup, 'ct-pip-expand')).toBe('none')
  })

  test('redirect hides only the redirect icon', () => {
    const popup = mountPip({ onTap: 'redirect' })
    expect(displayOf(popup, 'ct-pip-open-new')).toBe('none')
    expect(displayOf(popup, 'ct-pip-expand')).toBe('')
  })

  test('controls keeps both icons', () => {
    const popup = mountPip({ onTap: 'controls' })
    expect(displayOf(popup, 'ct-pip-open-new')).toBe('')
    expect(displayOf(popup, 'ct-pip-expand')).toBe('')
  })

  test('crossing the mobile breakpoint switches to the mobile click mode', () => {
    const popup = mountPip({ onTap: 'redirect' }, { onTap: 'expand' })
    window.innerWidth = 400
    popup.handleResize(popup.getActiveMedia(), popup.container)
    expect(displayOf(popup, 'ct-pip-open-new')).toBe('')
    expect(displayOf(popup, 'ct-pip-expand')).toBe('none')

    mediaOf(popup).click()
    const overlay = popup.shadowRoot.querySelector('.ct-pip-overlay')
    expect(overlay.classList.contains('ct-pip--expanded')).toBe(true)
  })

  test('drag follows the pointer outside the pip and stops on release', () => {
    const { popup, container } = mountDraggablePip()
    firePointer(mediaOf(popup), 'pointerdown', { buttons: 1, clientX: 5, clientY: 5 })
    firePointer(document.body, 'pointermove', { buttons: 1, clientX: 105, clientY: 55 })
    expect(container.style.left).toBe('100px')

    firePointer(document.body, 'pointerup', { buttons: 0, clientX: 105, clientY: 55 })
    firePointer(document.body, 'pointermove', { buttons: 0, clientX: 300, clientY: 300 })
    expect(container.style.left).toBe('')
  })

  test('drag does not start when the button was released unseen', () => {
    const { popup, container } = mountDraggablePip()
    firePointer(mediaOf(popup), 'pointerdown', { buttons: 1, clientX: 5, clientY: 5 })
    firePointer(container, 'pointermove', { buttons: 0, clientX: 60, clientY: 60 })
    firePointer(container, 'pointermove', { buttons: 1, clientX: 90, clientY: 90 })
    expect(container.setPointerCapture).not.toHaveBeenCalled()
    expect(container.style.left).toBe('')
  })

  test('a second finger does not take over the drag', () => {
    const { popup, container } = mountDraggablePip()
    firePointer(mediaOf(popup), 'pointerdown', { buttons: 1, clientX: 5, clientY: 5 })
    firePointer(mediaOf(popup), 'pointerdown', {
      pointerId: 2, isPrimary: false, buttons: 1, clientX: 50, clientY: 50
    })
    firePointer(document.body, 'pointermove', { buttons: 1, clientX: 105, clientY: 55 })
    expect(container.setPointerCapture).toHaveBeenCalledWith(1)
    expect(container.style.left).toBe('100px')
  })

  test('closing the pip mid-drag stops listening to the pointer', () => {
    const { popup, container } = mountDraggablePip()
    firePointer(mediaOf(popup), 'pointerdown', { buttons: 1, clientX: 5, clientY: 5 })
    popup.remove()
    firePointer(document.body, 'pointermove', { buttons: 1, clientX: 105, clientY: 55 })
    expect(container.setPointerCapture).not.toHaveBeenCalled()
  })
})
