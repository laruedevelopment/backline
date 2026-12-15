// Avisos breves (abajo, sobre la navegación) para lo que falla sin que la pantalla tenga su propio mensaje.
type Listener = (msg: string) => void
const listeners = new Set<Listener>()
export const onToast = (l: Listener) => { listeners.add(l); return () => { listeners.delete(l) } }
export const toast = (msg: string) => listeners.forEach((l) => l(msg))
