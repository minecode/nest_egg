import { describe, expect, it } from 'vitest'
import { forcesLimitedMode } from './storageMode'

const computer = {}
const android = { orientation: 0 }

describe('forcesLimitedMode', () => {
  it('leaves a computer in folder mode and keeps Android in limited mode (ADR-0011)', () => {
    expect(forcesLimitedMode('', computer)).toBe(false)
    expect(forcesLimitedMode('', android)).toBe(true)
  })

  it('?storage=limited asks for limited mode anywhere', () => {
    expect(forcesLimitedMode('?storage=limited', computer)).toBe(true)
    expect(forcesLimitedMode('?storage=limited', android)).toBe(true)
  })

  it('?storage=folder lets Android into folder mode, for the checks on real phones (#296)', () => {
    expect(forcesLimitedMode('?storage=folder', android)).toBe(false)
    expect(forcesLimitedMode('?storage=folder', computer)).toBe(false)
  })

  it('any other value changes nothing', () => {
    expect(forcesLimitedMode('?storage=', android)).toBe(true)
    expect(forcesLimitedMode('?storage=cloud&demo', android)).toBe(true)
    expect(forcesLimitedMode('?storage=cloud', computer)).toBe(false)
  })
})
