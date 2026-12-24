import { describe, expect, it } from 'vitest'
import { trackViewportBlock } from './viewport'

/** A visual viewport we can resize and zoom by hand. */
function fakeViewport(height: number, scale = 1) {
  const target = new EventTarget() as EventTarget & { height: number; scale: number }
  target.height = height
  target.scale = scale
  return target
}

describe('trackViewportBlock (telemovel.md §4.3)', () => {
  it('writes the visible height, and follows the keyboard opening and closing', () => {
    const root = document.createElement('div')
    const vv = fakeViewport(844)
    const stop = trackViewportBlock(root, vv as unknown as VisualViewport)
    expect(root.style.getPropertyValue('--viewport-block')).toBe('844px')
    vv.height = 507.6
    vv.dispatchEvent(new Event('resize'))
    expect(root.style.getPropertyValue('--viewport-block')).toBe('508px')
    stop()
    vv.height = 844
    vv.dispatchEvent(new Event('resize'))
    expect(root.style.getPropertyValue('--viewport-block')).toBe('508px')
  })

  it('keeps the last height while pinch-zoomed', () => {
    const root = document.createElement('div')
    const vv = fakeViewport(844)
    trackViewportBlock(root, vv as unknown as VisualViewport)
    vv.scale = 2
    vv.height = 422
    vv.dispatchEvent(new Event('resize'))
    expect(root.style.getPropertyValue('--viewport-block')).toBe('844px')
  })

  it('does nothing without visualViewport', () => {
    const root = document.createElement('div')
    trackViewportBlock(root, null)()
    expect(root.style.getPropertyValue('--viewport-block')).toBe('')
  })
})
