import { describe, expect, it, vi } from 'vitest'
import { takeDemoParam } from './demoLink'

function at(href: string) {
  const history = { state: { k: 1 }, replaceState: vi.fn() }
  return { result: takeDemoParam({ href }, history), history }
}

describe('takeDemoParam', () => {
  it('asks for the demo and takes the parameter off the address, keeping the rest', () => {
    const { result, history } = at('https://app.example/?demo&storage=limited#despesas')
    expect(result).toBe(true)
    expect(history.replaceState).toHaveBeenCalledWith({ k: 1 }, '', '/?storage=limited#despesas')
  })

  it.each(['?demo', '?demo=1', '?demo='])('any value counts: %s', (q) => {
    const { result, history } = at(`https://app.example/${q}`)
    expect(result).toBe(true)
    expect(history.replaceState).toHaveBeenCalledWith({ k: 1 }, '', '/')
  })

  it('without the parameter: no demo and the address is left alone', () => {
    const { result, history } = at('https://app.example/?storage=limited#dashboard')
    expect(result).toBe(false)
    expect(history.replaceState).not.toHaveBeenCalled()
  })
})
