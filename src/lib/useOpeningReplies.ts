import { useCallback, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { listBandOpenings } from './openings'
import { supabase } from './supabase'

const key = (bandId: string) => `backline-openings-seen:${bandId}`
const readSeen = (bandId: string) => { try { return Number(localStorage.getItem(key(bandId))) || 0 } catch { return 0 } }

/** Respuestas a las búsquedas abiertas de la banda y cuántas no ha visto quien administra (se recuerda en este aparato). */
export function useOpeningReplies(bandId: string | undefined, isAdmin: boolean) {
  const { data = [] } = useQuery({ queryKey: ['band-openings', bandId], queryFn: () => listBandOpenings(bandId!), enabled: !!bandId && !!supabase && isAdmin })
  const total = data.filter((o) => o.status === 'open').reduce((t, o) => t + o.replies, 0)
  const [seen, setSeen] = useState(() => (bandId ? readSeen(bandId) : 0))
  const markSeen = useCallback(() => {
    if (!bandId) return
    try { localStorage.setItem(key(bandId), String(total)) } catch { /* solo en memoria */ }
    setSeen(total)
  }, [bandId, total])
  return { total, unseen: Math.max(0, total - seen), markSeen }
}
