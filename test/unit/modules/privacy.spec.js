import Privacy from '../../../src/modules/privacy'

const build = () => {
  const request = {
    addSystemDataToObject: jest.fn((data) => data),
    cancelQueuedOptIns: jest.fn(),
    saveAndFireRequest: jest.fn()
  }
  const instanceManager = {
    state: { isPrivacyArrPushed: true, privacyArray: [], blockRequest: false, isOptInRequest: false },
    storage: { setMetaProp: jest.fn() }
  }
  const privacy = new Privacy({
    request,
    account: { dataPostURL: 'https://x.com/a?t=96' },
    logger: { debug: jest.fn(), error: jest.fn() },
    instanceManager
  })
  return { privacy, request, instanceManager }
}

describe('modules/privacy', () => {
  test('opting out cancels queued opt-ins before sending the opt-out', () => {
    const { privacy, request, instanceManager } = build()

    privacy.push({ optOut: true })

    expect(request.cancelQueuedOptIns).toHaveBeenCalledTimes(1)
    expect(request.saveAndFireRequest).toHaveBeenCalledWith(expect.stringContaining('optOut=true'), false)
    expect(request.cancelQueuedOptIns.mock.invocationCallOrder[0])
      .toBeLessThan(request.saveAndFireRequest.mock.invocationCallOrder[0])
    expect(instanceManager.state.isOptInRequest).toBe(false)
  })

  test('opting in does not cancel queued opt-ins', () => {
    const { privacy, request, instanceManager } = build()

    privacy.push({ optOut: false })

    expect(request.cancelQueuedOptIns).not.toHaveBeenCalled()
    expect(request.saveAndFireRequest).toHaveBeenCalledWith(expect.stringContaining('optOut=false'), false)
    expect(instanceManager.state.isOptInRequest).toBe(true)
  })

  test.each([[{ useIP: true }], [{ optOut: 'true' }]])('%j does not cancel queued opt-ins', (setting) => {
    const { privacy, request } = build()

    privacy.push(setting)

    expect(request.cancelQueuedOptIns).not.toHaveBeenCalled()
  })
})
