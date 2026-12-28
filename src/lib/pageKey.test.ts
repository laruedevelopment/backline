import { describe, expect, it } from 'vitest'
import { pageKey } from './pageKey'

const k = (key: string, code = '', keyCode = 0) => pageKey({ key, code, keyCode })

describe('pageKey', () => {
  it('Chocolate Plus en Keyboard A y B', () => {
    expect(['ArrowDown', 'ArrowRight', 'PageDown'].map((x) => k(x))).toEqual([1, 1, 1])
    expect(['ArrowUp', 'ArrowLeft', 'PageUp'].map((x) => k(x))).toEqual([-1, -1, -1])
  })
  it('reconoce la tecla aunque `key` no sea estándar', () => {
    expect(k('Unidentified', 'PageDown')).toBe(1)
    expect(k('', '', 33)).toBe(-1)
  })
  it('ignora las demás', () => expect([k('a', 'KeyA', 65), k(' ', 'Space', 32), k('Enter', 'Enter', 13)]).toEqual([0, 0, 0]))
})
