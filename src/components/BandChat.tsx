import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CHAT_PAGE, deleteMessage, listMembers, listMessages, listMessagesBefore, markChatRead, sendMessage, type Post } from '../lib/api'
import { ask } from '../lib/confirm'
import { supabase } from '../lib/supabase'
import { useAuth } from '../store/useAuth'
import { useActiveBand } from '../store/useBandSession'
import { isUpcoming, useEvents } from '../lib/useEvents'
import { ReportSheet, type ReportTarget } from './ReportSheet'
import ListSkeleton from './Skeleton'
import Thread from './Thread'

/** Conversación del chat de la banda activa (la usan la pantalla de Chat y el panel lateral). Al verla se da por leída. */
export default function BandChat() {
  const band = useActiveBand()
  const userId = useAuth((s) => s.session?.user.id)
  const qc = useQueryClient()
  const bandId = band?.id
  const { data: posts, isLoading } = useQuery({ queryKey: ['band-messages', bandId], queryFn: () => listMessages(bandId!), enabled: !!supabase && !!bandId })
  // «Ver anteriores»: los mensajes más viejos que los recientes (que se mantienen al día solos).
  const [olderBy, setOlderBy] = useState<{ band?: string; older: Post[]; noMore: boolean }>({ older: [], noMore: false })
  const { older, noMore } = olderBy.band === bandId ? olderBy : { older: [] as Post[], noMore: false }
  const [loadingMore, setLoadingMore] = useState(false)
  const recent = posts ?? []
  const all = older.length ? [...older, ...recent.filter((p) => !older.some((o) => o.id === p.id))] : recent
  async function loadMore() {
    if (!bandId || loadingMore || !all.length) return
    setLoadingMore(true)
    try {
      const more = await listMessagesBefore(bandId, all[0].createdAt)
      setOlderBy({ band: bandId, older: [...more, ...older], noMore: more.length < CHAT_PAGE })
    } catch { /* se puede intentar de nuevo */ } finally { setLoadingMore(false) }
  }
  const canLoadMore = !noMore && recent.length >= CHAT_PAGE
  const { data: members = [] } = useQuery({ queryKey: ['members', bandId], queryFn: () => listMembers(bandId!), enabled: !!supabase && !!bandId })
  const [report, setReport] = useState<ReportTarget | null>(null)
  const { events, rsvp } = useEvents(bandId, userId)
  const next = events.find(isUpcoming)
  const remove = useMutation({ mutationFn: (id: string) => deleteMessage(id), onSuccess: (_, id) => { setOlderBy((o) => ({ ...o, older: o.older.filter((p) => p.id !== id) })); return qc.invalidateQueries({ queryKey: ['band-messages', bandId] }) } })

  // Lo que hay en pantalla se da por leído (al abrir y cada vez que llega algo con la conversación abierta).
  const lastId = posts?.[posts.length - 1]?.id
  useEffect(() => {
    if (!bandId || !userId || !supabase) return
    void markChatRead(bandId, userId).then(() => qc.invalidateQueries({ queryKey: ['chat-unread'] })).catch(() => {})
  }, [bandId, userId, lastId, qc])

  if (!band || !userId) return <ListSkeleton rows={4} />
  if (isLoading || !posts) return <ListSkeleton rows={4} />
  const canWrite = band.role !== 'guest'
  // Respuestas de un toque: mandan el mensaje y, si hay un evento próximo, también responden la asistencia.
  const quick = [
    { label: '👍 Voy', text: '👍 Voy', also: next ? () => rsvp(next.id, 'yes') : undefined },
    { label: '⏰ Llego tarde', text: '⏰ Llego tarde', also: next ? () => rsvp(next.id, 'maybe') : undefined },
    { label: '🤔 Tal vez', text: '🤔 Tal vez', also: next ? () => rsvp(next.id, 'maybe') : undefined },
    { label: '🙁 No puedo', text: '🙁 No puedo', also: next ? () => rsvp(next.id, 'no') : undefined },
  ]
  const canModerate = band.role === 'owner' || band.role === 'admin'
  return (
    <>
    <Thread
      onReport={(p) => setReport({ kind: 'message', id: p.id, label: 'este mensaje', excerpt: p.body })}
      variant="chat" quick={quick} posts={all} onLoadMore={canLoadMore ? () => void loadMore() : undefined} loadingMore={loadingMore} members={members} userId={userId} max={2000}
      placeholder="Escribe un mensaje…" emptyText="Aquí empieza el chat de la banda. Escribe el primer mensaje."
      canDelete={(p) => p.profileId === userId || canModerate}
      onDelete={async (p) => { if (await ask({ title: '¿Borrar el mensaje?', body: 'Se borra para toda la banda.', confirmLabel: 'Borrar' })) remove.mutate(p.id) }}
      onSend={canWrite ? async (body) => { await sendMessage(band.id, userId, body); await qc.invalidateQueries({ queryKey: ['band-messages', band.id] }) } : null}
    />
    {report && <ReportSheet target={report} onClose={() => setReport(null)} />}
    </>
  )
}
