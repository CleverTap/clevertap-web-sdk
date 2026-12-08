import {
  getPipOnClickJsName,
  getPipOnTap,
  isPipCloseOnPageSwitch
} from '../../../../src/util/web-popupPIP/pipPopupUtils'

describe('pip onTap payload', () => {
  test('absent and unknown onTap stay on controls', () => {
    expect(getPipOnTap({})).toBe('controls')
    expect(getPipOnTap({ onTap: 'hover' })).toBe('controls')
  })

  test('redirect and expand are returned as sent', () => {
    expect(getPipOnTap({ onTap: 'redirect' })).toBe('redirect')
    expect(getPipOnTap({ onTap: 'expand' })).toBe('expand')
  })

  test('closeOnPageSwitch is true only for boolean true', () => {
    expect(isPipCloseOnPageSwitch({ closeOnPageSwitch: true })).toBe(true)
    expect(isPipCloseOnPageSwitch({ closeOnPageSwitch: 'true' })).toBe(false)
  })

  test('run js reads jsFunc before legacy js name fields', () => {
    const preferred = getPipOnClickJsName({
      onClick: { jsFunc: 'runClip', js: 'legacy' }
    })
    const legacy = getPipOnClickJsName({ onClick: { js: 'legacy' } })
    expect(preferred).toBe('runClip')
    expect(legacy).toBe('legacy')
  })
})
