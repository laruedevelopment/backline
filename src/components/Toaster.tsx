import { useEffect, useState } from 'react'
import { onToast } from '../lib/toast'

export default function Toaster() {
  const [msg, setMsg] = useState('')
  useEffect(() => {
    let t = 0
    const off = onToast((m) => { setMsg(m); window.clearTimeout(t); t = window.setTimeout(() => setMsg(''), 4500) })
    return () => { off(); window.clearTimeout(t) }
  }, [])
  if (!msg) return null
  return <div className="toast" role="status" aria-live="polite">{msg}</div>
}
