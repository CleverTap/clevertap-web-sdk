import VariableStore from '../../../../src/modules/variables/variableStore'

describe('VariableStore fetch callbacks', () => {
  let store
  let event

  beforeEach(() => {
    event = { push: jest.fn() }
    store = new VariableStore({
      logger: { debug: jest.fn(), error: jest.fn() },
      account: {},
      request: {},
      event,
      instanceManager: { storage: { saveToLSorCookie: jest.fn() } }
    })
  })

  test('invokes a fetch callback only for the next retrieved variables', () => {
    const callback = jest.fn()
    const onChange = jest.fn()
    store.addVariablesChangedCallback(onChange)

    store.fetchVariables(callback)
    store.mergeVariables({ example: 'first' })
    store.mergeVariables({ example: 'second' })

    expect(callback).toHaveBeenCalledTimes(1)
    expect(onChange).toHaveBeenCalledTimes(2)
  })

  test('a callback-free fetch replaces an earlier pending callback', () => {
    const callback = jest.fn()
    store.fetchVariables(callback)
    store.fetchVariables()
    store.mergeVariables({ example: 'value' })

    expect(callback).not.toHaveBeenCalled()
  })

  test('only notifies the latest callback when fetches overlap', () => {
    const first = jest.fn()
    const second = jest.fn()
    store.fetchVariables(first)
    store.fetchVariables(second)
    store.mergeVariables({ example: 'value' })

    expect(first).not.toHaveBeenCalled()
    expect(second).toHaveBeenCalledTimes(1)
  })

  test('handles a response delivered synchronously during event.push', () => {
    const callback = jest.fn()
    event.push.mockImplementation(() => store.mergeVariables({ example: 'value' }))
    store.fetchVariables(callback)

    expect(callback).toHaveBeenCalledTimes(1)
  })

  test('does not consume a new fetch started by a variable change handler', () => {
    const first = jest.fn()
    const second = jest.fn()
    store.registerVariable({
      name: 'example',
      update: () => store.fetchVariables(second)
    })
    store.fetchVariables(first)
    store.mergeVariables({ example: 'first' })

    expect(first).toHaveBeenCalledTimes(1)
    expect(second).not.toHaveBeenCalled()

    store.mergeVariables({})
    expect(second).toHaveBeenCalledTimes(1)
  })

  test('retains a new fetch started by the completed callback', () => {
    const second = jest.fn()
    const first = jest.fn(() => store.fetchVariables(second))
    store.fetchVariables(first)
    store.mergeVariables({ example: 'first' })
    store.mergeVariables({ example: 'second' })

    expect(first).toHaveBeenCalledTimes(1)
    expect(second).toHaveBeenCalledTimes(1)
  })
})
