import _tr from '../../../src/util/tr'
import InstanceManager from '../../../src/util/instanceManager'
import InstanceStorageManager from '../../../src/util/instanceStorageManager'
import { Encryption } from '../../../src/modules/security/Encryption'
import { getCampaignObject } from '../../../src/util/clevertap'
import { $ct } from '../../../src/util/storage'
import { WEB_POPUP_TEMPLATES } from '../../../src/util/constants'
import { clearAllStorage } from './storageTestUtils'

const ID = '1784217898'
const SCROLL = { scroll: 5 }

const popup = (deliveryTrigger, { id = ID, text = 'hi', ...display } = {}) => ({
  wzrk_id: `${id}_20261223`,
  wzrk_pivot: 'wzrk_default',
  msgContent: { type: 1, html: `<html><body>${text}</body></html>` },
  display: { wtarget_type: 0, layout: WEB_POPUP_TEMPLATES.ADVANCED_BUILDER, adp: true, efc: 1, desktopConfig: {}, deliveryTrigger, ...display }
})

const createInstance = (accountId, isDefault = true, state) => {
  const instanceManager = new InstanceManager(accountId, isDefault)
  if (state) instanceManager.state = state
  instanceManager.storage = new InstanceStorageManager(accountId, isDefault, new Encryption())
  const views = []
  const logger = { debug: jest.fn(), error: jest.fn(), info: jest.fn() }
  const instance = { renderNotificationViewed: ({ msgId }) => views.push(msgId.split('_')[0]), renderNotificationClicked: jest.fn() }
  return {
    views,
    state: instanceManager.state,
    storage: instanceManager.storage,
    respond (...campaigns) {
      _tr({ inapp_notifs: campaigns }, { device: { gcookie: 'guid' }, session: { sessionId: 1 }, request: {}, logger, region: 'eu1', instanceManager, instance })
    }
  }
}

const scroll = () => {
  Object.defineProperty(document.documentElement, 'scrollHeight', { value: 2000, configurable: true })
  Object.defineProperty(document.documentElement, 'clientHeight', { value: 1000, configurable: true })
  document.documentElement.scrollTop = 500
  window.dispatchEvent(new Event('scroll'))
}
const exitPage = () => {
  const event = new Event('mouseleave')
  event.clientY = -1
  document.dispatchEvent(event)
}
const wait = (seconds) => () => jest.advanceTimersByTime(seconds * 1000)

const shown = () => document.querySelectorAll('[ct-campaign-id]')
const close = () => shown().forEach((popup) => popup.remove())

describe('copies of the same campaign', () => {
  let ct
  const listeners = []

  beforeEach(() => {
    clearAllStorage()
    document.body.innerHTML = ''
    window.matchMedia = () => ({ matches: true })
    // Listeners on window and document outlive a test, so they are removed after it
    ;[window, document].forEach((target) => {
      const add = target.addEventListener.bind(target)
      jest.spyOn(target, 'addEventListener').mockImplementation((...args) => {
        listeners.push([target, args])
        add(...args)
      })
    })
    ct = createInstance('TEST-ACC-AAA')
  })

  afterEach(() => {
    jest.restoreAllMocks()
    listeners.splice(0).forEach(([target, args]) => target.removeEventListener(...args))
    jest.clearAllTimers()
  })

  const TRIGGERS = [
    ['scroll', SCROLL, {}, scroll],
    ['inactivity', { inactive: 10 }, {}, wait(10)],
    ['delay', { deliveryDelayed: 10 }, {}, wait(10)],
    ['exit intent', { isExitIntent: true }, {}, exitPage],
    ['display delay', undefined, { delay: 10 }, wait(10)],
    ['older exit intent', undefined, { wtarget_type: 1 }, exitPage]
  ]

  test.each(TRIGGERS)('%s: 3 waiting copies are recorded once', (_, trigger, display, fire) => {
    for (let i = 0; i < 3; i++) ct.respond(popup(trigger, display))
    expect(shown()).toHaveLength(0)
    fire()
    fire()

    expect(shown()).toHaveLength(1)
    expect(ct.state.pendingCampaigns).toEqual({})
    // The older exit intent has no frequency caps, and raises the event when its iframe loads
    if (display.wtarget_type !== 1) {
      expect(ct.views).toEqual([ID])
      expect(getCampaignObject(ct.storage).wfc[ID]).toHaveLength(1)
    }
  })

  test.each(TRIGGERS)('%s: a campaign that is sent once shows', (_, trigger, display, fire) => {
    ct.respond(popup(trigger, display))
    fire()

    expect(shown()).toHaveLength(1)
  })

  test.each([
    ['delivery trigger', { deliveryDelayed: 10 }, {}],
    ['display', undefined, { delay: 10 }]
  ])('%s delay does not start over with a new copy, and the newest copy shows', (_, trigger, display) => {
    ct.respond(popup(trigger, { ...display, text: 'page A' }))
    wait(6)()
    ct.respond(popup(trigger, { ...display, text: 'page B' }))
    wait(3)()
    expect(shown()).toHaveLength(0)
    wait(1)()

    expect(shown()[0].querySelector('iframe').srcdoc).toContain('page B')
    wait(20)()
    expect(ct.views).toEqual([ID])
  })

  test.each([true, false])('a copy that comes while the campaign is showing is skipped, dismissSpamControl %s', (dismissSpamControl) => {
    ct.state.dismissSpamControl = dismissSpamControl
    ct.respond(popup())
    ct.respond(popup())
    ct.respond(popup(SCROLL))
    close()
    scroll()

    expect(ct.views).toEqual([ID])
    expect(getCampaignObject(ct.storage).wfc[ID]).toHaveLength(1)
  })

  test.each([0, null])('display delay of a popup with wtarget_type %s does not show again after it was closed', (wtargetType) => {
    for (let i = 0; i < 3; i++) {
      ct.respond(popup(undefined, { delay: 10, wtarget_type: wtargetType }))
      wait(4)()
    }
    close()
    wait(20)()

    expect(ct.views).toEqual([ID])
  })

  test.each(Object.entries(WEB_POPUP_TEMPLATES))('template %s: copies that wait or come while it is showing are not recorded', (_, layout) => {
    window.ResizeObserver = class { observe () {} unobserve () {} }
    window.clevertap = { renderNotificationViewed: jest.fn() }
    // Image only needs these elements
    const text = '<div id="container"><img id="imageOnlyPopup"></div>'
    for (let i = 0; i < 3; i++) ct.respond(popup(SCROLL, { layout, text }))
    scroll()
    ct.respond(popup(undefined, { layout, text }))

    expect(shown()).toHaveLength(1)
    expect(getCampaignObject(ct.storage).wfc[ID]).toHaveLength(1)
  })

  test.each([true, false])('image only: a copy is skipped while the image loads, and shows if the image failed, dismissSpamControl %s', (dismissSpamControl) => {
    window.ResizeObserver = class { observe () {} unobserve () {} }
    window.clevertap = { renderNotificationViewed: ({ msgId }) => ct.views.push(msgId.split('_')[0]) }
    ct.state.dismissSpamControl = dismissSpamControl
    const imageOnly = () => popup(undefined, { layout: WEB_POPUP_TEMPLATES.IMAGE_ONLY, text: '<div id="container"><img id="imageOnlyPopup"></div>' })
    ct.respond(imageOnly())
    const image = shown()[0].firstChild.shadowRoot.getElementById('imageOnlyPopup')
    ct.respond(imageOnly())
    expect(ct.views).toEqual([ID])

    image.dispatchEvent(new Event('error'))
    expect(shown()).toHaveLength(0)
    ct.respond(imageOnly())
    expect(shown()).toHaveLength(1)
    expect(ct.views).toEqual([ID, ID])

    // A late error of the removed popup must not remove the new one
    image.dispatchEvent(new Event('error'))
    expect(shown()).toHaveLength(1)
  })

  test('the campaign can show again after it was closed, when LC sends it again', () => {
    for (let i = 0; i < 2; i++) {
      ct.respond(popup(SCROLL))
      scroll()
      close()
    }

    expect(ct.views).toEqual([ID, ID])
  })

  test('different campaigns do not affect each other', () => {
    ct.respond(popup(SCROLL), popup(SCROLL, { id: '111' }))
    ct.respond(popup(SCROLL, { id: '111' }))
    scroll()

    expect(ct.views.sort()).toEqual(['111', ID])
  })

  test('a display delay does not process the other campaigns of the response again', () => {
    ct.respond(popup(undefined, { delay: 10 }), popup(undefined, { id: '111' }))
    close()
    wait(10)()

    expect(ct.views).toEqual(['111', ID])
  })

  test.each([
    ['older exit intent', undefined, { wtarget_type: 1, delay: 10 }],
    ['exit intent', { isExitIntent: true }, { delay: 10 }],
    ['exit intent of an interstitial', { isExitIntent: true, scroll: 5 }, { delay: 10, layout: WEB_POPUP_TEMPLATES.INTERSTITIAL }]
  ])('%s with a display delay shows once and leaves nothing behind', (_, trigger, display) => {
    const onError = jest.fn()
    window.addEventListener('error', onError)
    ct.respond(popup(trigger, display))
    ct.respond(popup(trigger, display))
    for (let i = 0; i < 3; i++) {
      exitPage()
      scroll()
      wait(10)()
    }

    expect(shown()).toHaveLength(1)
    expect(ct.state.pendingCampaigns).toEqual({})
    expect(onError).not.toHaveBeenCalled()
  })

  test('previews are replaced with every change', () => {
    ct.respond(popup(undefined, { preview: true, text: 'old' }))
    ct.respond(popup(undefined, { preview: true, text: 'new' }))

    expect(shown()).toHaveLength(1)
    expect(shown()[0].querySelector('iframe').srcdoc).toContain('new')
  })

  test('works for the default instance, which uses $ct as its state', () => {
    const defaultInstance = createInstance('TEST-ACC-CCC', true, $ct)
    for (let i = 0; i < 3; i++) defaultInstance.respond(popup(SCROLL))
    scroll()

    expect(defaultInstance.views).toEqual([ID])
  })

  test('copies waiting in one instance do not affect another instance', () => {
    const other = createInstance('TEST-ACC-BBB', false)
    ct.respond(popup(SCROLL))
    other.respond(popup(SCROLL, { id: '111' }))

    expect(Object.keys(ct.state.pendingCampaigns)).toEqual([ID])
    expect(Object.keys(other.state.pendingCampaigns)).toEqual(['111'])
  })
})
