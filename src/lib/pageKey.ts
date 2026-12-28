type KeyLike = Pick<KeyboardEvent, 'key' | 'code' | 'keyCode'>

const NEXT = ['ArrowRight', 'ArrowDown', 'PageDown', 'UIKeyInputPageDown']
const PREV = ['ArrowLeft', 'ArrowUp', 'PageUp', 'UIKeyInputPageUp']

/** Tecla de un pedal o teclado → 1 (adelante), -1 (atrás) o 0. Mira también `code` y `keyCode` por si el teléfono no manda un `key` estándar. */
export function pageKey(e: KeyLike): 1 | -1 | 0 {
  if (NEXT.includes(e.key) || NEXT.includes(e.code) || e.keyCode === 34) return 1
  if (PREV.includes(e.key) || PREV.includes(e.code) || e.keyCode === 33) return -1
  return 0
}
