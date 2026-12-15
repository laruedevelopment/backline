import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft } from 'lucide-react'
import Avatar from '../components/Avatar'
import BandMark from '../components/BandMark'
import ListSkeleton from '../components/Skeleton'
import { getPublicMusician, musicianBands } from '../lib/community'
import { waLink } from '../lib/identity'
import { useAuth } from '../store/useAuth'
import { ReportSheet } from '../components/ReportSheet'
import FollowButton from '../components/FollowButton'
import { amAdult } from '../lib/feed'
import { ask as confirmAsk } from '../lib/confirm'
import { acceptFriend, blockUser, requestFriend } from '../lib/social'
import { useFriends } from '../lib/useLive'
import { supabase } from '../lib/supabase'

/** Perfil público de un músico (solo lo que esa persona decidió mostrar). */
export default function PublicMusicianPage() {
  const { id } = useParams()
  const me = useAuth((s) => s.session?.user.id)
  const [copied, setCopied] = useState(false)
  const qc = useQueryClient()
  const { data: friends = [] } = useFriends()
  const [friendError, setFriendError] = useState('')
  const [reporting, setReporting] = useState(false)
  const rel = friends.find((f) => f.id === id)
  // Los menores de edad no tienen mensajes, amistades ni seguidores: no se les muestran botones que el sistema rechaza.
  const { data: adult } = useQuery({ queryKey: ['am-adult', me], queryFn: () => amAdult(me!), enabled: !!supabase && !!me, staleTime: 30 * 60_000 })
  const ask = useMutation({
    mutationFn: () => (rel?.direction === 'in' ? acceptFriend(rel.friendshipId) : requestFriend(me!, id!)),
    onSuccess: () => { setFriendError(''); return qc.invalidateQueries({ queryKey: ['friends'] }) },
    onError: (e) => {
      const t = String((e as Error)?.message ?? '')
      setFriendError(/demasiad/i.test(t) ? 'Hoy ya enviaste muchas solicitudes. Intenta de nuevo mañana.' : /bloque|no puedes/i.test(t) ? 'No puedes enviarle una solicitud a esta persona.' : 'No se pudo enviar la solicitud. Revisa tu conexión e intenta de nuevo.')
    },
  })
  const musicianQ = useQuery({ queryKey: ['public-musician', id], queryFn: () => getPublicMusician(id!), enabled: !!id })
  const { data: bands = [] } = useQuery({ queryKey: ['public-musician-bands', id], queryFn: () => musicianBands(id!), enabled: !!id })

  if (musicianQ.isLoading) return <ListSkeleton rows={4} />
  const m = musicianQ.data
  if (!m) return <p className="empty">Ese perfil no es público o ya no existe. <Link to="/explorar/musicos" style={{ color: 'var(--amber)' }}>Volver a Comunidad</Link></p>

  const wa = m.whatsapp ? waLink(m.whatsapp, `Hola ${m.name.split(' ')[0]}, te vi en Backline y me gustaría hablar contigo.`) : undefined

  async function share() {
    const url = `${window.location.origin}${import.meta.env.BASE_URL}explorar/musicos/${m!.id}`
    try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 2500) } catch { /* sin permiso */ }
  }

  return (
    <>
      <Link to="/explorar/musicos" className="back" style={{ marginTop: 8 }}><ArrowLeft size={18} aria-hidden /> Músicos</Link>
      <div className="page-head" style={{ gridTemplateColumns: 'auto 1fr', alignItems: 'center', columnGap: 16, paddingTop: 6 }}>
        <Avatar name={m.name} url={m.avatarUrl} size="lg" />
        <div style={{ display: 'grid', gap: 4, minWidth: 0 }}>
          <span className="eyebrow">Músico{m.id === me ? ' · eres tú' : ''}</span>
          <h1 className="page-title" style={{ fontSize: 'clamp(1.8rem, 8vw, 2.6rem)' }}>{m.name}</h1>
        </div>
      </div>
      <p className="page-sub">{m.city || 'Sin ciudad'}</p>
      {m.instruments.length > 0 && <div className="chips">{m.instruments.map((i) => <span key={i} className="tag key">{i}</span>)}</div>}
      {m.bio && <p style={{ marginTop: 14, maxWidth: '60ch', whiteSpace: 'pre-line' }}>{m.bio}</p>}
      <div className="row" style={{ marginTop: 14, flexWrap: 'wrap' }}>
        {supabase && me && m.id !== me && adult !== false && <Link className="btn primary" to={`/explorar/amigos/${m.id}`}>Enviar mensaje</Link>}
        {supabase && me && m.id !== me && adult !== false && rel?.direction !== 'friend' && (
          rel?.direction === 'out' ? <button className="btn" disabled>Solicitud enviada</button>
          : <button className="btn" disabled={ask.isPending} onClick={() => ask.mutate()}>{rel?.direction === 'in' ? 'Aceptar amistad' : 'Agregar amigo'}</button>
        )}
        <button className="btn" onClick={() => void share()}>{copied ? 'Enlace copiado' : 'Copiar enlace'}</button>
        {m.id === me && <Link className="btn" to="/perfil">Editar mi perfil</Link>}
        {adult !== false && <FollowButton kind="profile" id={m.id} />}
        {m.id !== me && me && <button className="btn ghost" onClick={() => setReporting(true)}>Denunciar</button>}
        {m.id !== me && me && <button className="btn ghost danger" onClick={async () => { if (await confirmAsk({ title: `¿Bloquear a ${m.name}?`, body: 'No podrá enviarte solicitudes ni mensajes. Puedes desbloquearla en Mi perfil.', confirmLabel: 'Bloquear' })) { try { await blockUser(m.id); await qc.invalidateQueries({ queryKey: ['friends'] }); await qc.invalidateQueries({ queryKey: ['blocked'] }); setFriendError('Bloqueaste a esta persona.') } catch { setFriendError('No se pudo bloquear. Intenta de nuevo.') } } }}>Bloquear</button>}
      </div>
      {adult === false && m.id !== me && <p className="li-sub wrap" style={{ marginTop: 8 }}>Los mensajes, las amistades y seguir perfiles son solo para mayores de edad.</p>}
      {wa && m.id !== me && <p className="li-sub" style={{ marginTop: 8 }}>También puedes escribirle por <a href={wa} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--amber)', fontWeight: 600 }}>WhatsApp</a>.</p>}

      {reporting && <ReportSheet target={{ kind: 'profile', id: m.id, label: `a ${m.name}` }} onClose={() => setReporting(false)} />}
      {friendError && <p className="form-error" role="alert">{friendError}</p>}
      <div className="section-title">Sus bandas{bands.length ? ` · ${bands.length}` : ''}</div>
      {bands.length === 0 && <p className="li-sub wrap">No tiene bandas públicas.</p>}
      <div className="list" style={{ borderTop: bands.length ? undefined : 0 }}>
        {bands.map((b) => (
          <Link key={b.bandId} to={`/explorar/bandas/${b.bandId}`} className="li" style={{ minHeight: 64 }}>
            <BandMark name={b.name} logoUrl={b.logoUrl} />
            <div className="li-main">
              <div className="li-title">{b.name}</div>
              <div className="li-sub">{[b.instrument, b.city, b.genres.slice(0, 2).join(' · ')].filter(Boolean).join(' · ')}</div>
            </div>
          </Link>
        ))}
      </div>
    </>
  )
}
