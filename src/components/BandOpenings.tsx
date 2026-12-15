import { useState } from 'react'
import { Link } from 'react-router-dom'
import { HelpRow } from './InfoTip'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { ask } from '../lib/confirm'
import { instrumentOptions } from '../lib/identity'
import { createInvite } from '../lib/api'
import { useOpeningReplies } from '../lib/useOpeningReplies'
import { inviteLink } from '../lib/pendingInvite'
import { sendDirect } from '../lib/social'
import { createOpening, deleteOpening, kindText, listBandOpenings, listReplies, setOpeningStatus, type MyOpening, type NewOpening } from '../lib/openings'
import { supabase } from '../lib/supabase'
import { useAuth } from '../store/useAuth'
import Avatar from './Avatar'
import Sheet from './Sheet'

const blank = (city: string): NewOpening => ({ instrument: 'Bajo', kind: 'temporary', neededOn: '', city, details: '' })

/** «Busco músico» para el líder o admin: publicar qué instrumento necesita la banda y leer quién respondió. */
export default function BandOpenings({ bandId, bandName, city, isPublic }: { bandId: string; bandName: string; city: string; isPublic: boolean }) {
  const me = useAuth((s) => s.session?.user.id)
  const qc = useQueryClient()
  const [form, setForm] = useState<NewOpening | null>(null)
  const [viewing, setViewing] = useState<MyOpening | null>(null)
  const [error, setError] = useState('')
  const { markSeen } = useOpeningReplies(bandId, true)
  const { data: items = [] } = useQuery({ queryKey: ['band-openings', bandId], queryFn: () => listBandOpenings(bandId), enabled: !!supabase })
  const refresh = () => qc.invalidateQueries({ queryKey: ['band-openings', bandId] }).then(() => qc.invalidateQueries({ queryKey: ['openings'] }))
  const create = useMutation({
    mutationFn: (o: NewOpening) => createOpening(bandId, me!, o),
    onSuccess: async () => { setForm(null); setError(''); await refresh() },
    onError: () => setError('No se pudo publicar. Revisa tu conexión e intenta de nuevo.'),
  })
  const toggle = useMutation({ mutationFn: (o: MyOpening) => setOpeningStatus(o.id, o.status === 'open' ? 'closed' : 'open'), onSuccess: refresh })
  const remove = useMutation({ mutationFn: (o: MyOpening) => deleteOpening(o.id), onSuccess: refresh })
  if (!supabase) return null

  return (
    <>
      <h2 className="section-title">Busco músico</h2>
      <HelpRow text="¿Se fue el bajista o uno está enfermo para un toque? Publica qué necesitas y los músicos de Comunidad te responden." />
      {!isPublic && <p className="li-sub wrap" style={{ color: 'var(--amber)' }}>Para que otros músicos vean tus búsquedas, la banda debe ser pública (actívalo en Ajustes, en «Perfil público de la banda»).</p>}
      {items.length > 0 && (
        <div className="list">
          {items.map((o) => (
            <div key={o.id} className="li opening-row" style={{ opacity: o.status === 'closed' ? 0.6 : 1 }}>
              <div className="li-main">
                <div className="li-title">{o.instrument} · {kindText[o.kind]}{o.status === 'closed' ? ' · cerrada' : ''}</div>
                <div className="li-sub">{[o.neededOn && new Date(`${o.neededOn}T12:00:00-05:00`).toLocaleDateString('es-CO', { timeZone: 'America/Bogota', day: 'numeric', month: 'short' }), o.details].filter(Boolean).join(' · ') || 'Sin detalles'}</div>
              </div>
              <div className="opening-actions">
              <button className="btn sm" onClick={() => { setViewing(o); markSeen() }}>{o.replies} {o.replies === 1 ? 'respuesta' : 'respuestas'}</button>
              <button className="btn sm" disabled={toggle.isPending} onClick={() => toggle.mutate(o)}>{o.status === 'open' ? 'Cerrar' : 'Reabrir'}</button>
              <button className="btn sm danger" onClick={async () => { if (await ask({ title: '¿Borrar la búsqueda?', body: 'También se borran las respuestas.', confirmLabel: 'Borrar' })) remove.mutate(o) }}>Borrar</button>
              </div>
            </div>
          ))}
        </div>
      )}
      <button className="btn" onClick={() => { setForm(blank(city)); setError('') }}><Plus size={16} aria-hidden /> Publicar una búsqueda</button>

      {form && (
        <Sheet title={`Se busca músico para ${bandName}`} onClose={() => setForm(null)} onSubmit={(e) => { e.preventDefault(); if (!create.isPending) create.mutate(form) }}>
          <label className="field">Instrumento
            <select value={form.instrument} onChange={(e) => setForm({ ...form, instrument: e.target.value })}>{instrumentOptions.map((i) => <option key={i} value={i}>{i}</option>)}</select>
          </label>
          <div className="seg" role="group" aria-label="Tipo de búsqueda">
            {(['temporary', 'permanent'] as const).map((k) => <button type="button" key={k} className={form.kind === k ? 'active' : ''} aria-pressed={form.kind === k} onClick={() => setForm({ ...form, kind: k })}>{kindText[k]}</button>)}
          </div>
          {form.kind === 'temporary' && (
            <label className="field">Para qué fecha (opcional)
              <input type="date" value={form.neededOn} onChange={(e) => setForm({ ...form, neededOn: e.target.value })} />
            </label>
          )}
          <label className="field">Ciudad
            <input value={form.city} maxLength={60} onChange={(e) => setForm({ ...form, city: e.target.value })} />
          </label>
          <label className="field">Detalles
            <textarea rows={4} value={form.details} maxLength={1000} placeholder="Género, repertorio, cuándo ensayan, si se paga, nivel que buscan…" onChange={(e) => setForm({ ...form, details: e.target.value })} />
          </label>
          {error && <p className="form-error" role="alert">{error}</p>}
          <div className="sheet-foot"><div className="row"><button type="button" className="btn" onClick={() => setForm(null)}>Cancelar</button><button className="btn primary grow" disabled={create.isPending}>{create.isPending ? 'Publicando…' : 'Publicar'}</button></div></div>
        </Sheet>
      )}
      {viewing && <Replies opening={viewing} bandId={bandId} bandName={bandName} onClose={() => setViewing(null)} />}
    </>
  )
}

const APP_URL = typeof window === 'undefined' ? '' : `${window.location.origin}${import.meta.env.BASE_URL}`

function Replies({ opening, bandId, bandName, onClose }: { opening: MyOpening; bandId: string; bandName: string; onClose: () => void }) {
  const me = useAuth((s) => s.session?.user.id)
  const [sent, setSent] = useState<Record<string, boolean>>({})
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState('')
  // Definitivo: entra como integrante. Temporal: entra como invitado 7 días (luego deja de ver la banda solo).
  const guestDays = opening.kind === 'temporary' ? 7 : undefined
  async function invite(profileId: string) {
    if (!me || busy) return
    setBusy(profileId); setErr('')
    try {
      const code = await createInvite(bandId, me, guestDays)
      const what = guestDays ? `como invitado por ${guestDays} días` : 'como integrante'
      await sendDirect(me, profileId, `¡Hola! Te invitamos a entrar a ${bandName} ${what}. Abre este link, entra a Backline y quedas dentro de la banda: ${inviteLink(APP_URL, code)}\n(Si te pide un código: ${code})`)
      setSent((x) => ({ ...x, [profileId]: true }))
    } catch { setErr('No se pudo enviar la invitación. Revisa tu conexión e intenta de nuevo.') } finally { setBusy('') }
  }
  const { data: replies, isLoading } = useQuery({ queryKey: ['opening-replies', opening.id], queryFn: () => listReplies(opening.id) })
  return (
    <Sheet title={`Respuestas · ${opening.instrument}`} onClose={onClose}>
      {isLoading && <p className="li-sub">Cargando…</p>}
      {replies && replies.length > 0 && <p className="li-sub wrap">«Invitar» le manda por mensaje un link de la banda: al abrirlo queda dentro{guestDays ? ' como invitado por 7 días' : ' como integrante'}.</p>}
      {err && <p className="form-error" role="alert">{err}</p>}
      {replies && replies.length === 0 && <p className="li-sub">Todavía nadie respondió.</p>}
      <div className="list">
        {replies?.map((r) => {
          return (
            <div key={r.id} className="li" style={{ alignItems: 'flex-start' }}>
              <Avatar name={r.name} url={r.avatarUrl} />
              <div className="li-main">
                <div className="li-title">{r.name}</div>
                <div className="li-sub">{[r.instruments.slice(0, 3).join(' · '), r.city].filter(Boolean).join(' · ')}</div>
                <p className="opening-details">{r.message}</p>
                <div className="row" style={{ marginTop: 6 }}>
                  <button type="button" className="btn sm primary" disabled={!!busy || sent[r.profileId]} onClick={() => void invite(r.profileId)}>{sent[r.profileId] ? 'Invitación enviada ✓' : busy === r.profileId ? 'Enviando…' : guestDays ? 'Invitar 7 días' : 'Invitar a la banda'}</button>
                  <Link className="btn sm" to={`/explorar/amigos/${r.profileId}`} onClick={onClose}>Escribirle</Link>
                  <Link className="btn sm" to={`/explorar/musicos/${r.profileId}`} onClick={onClose}>Ver perfil</Link>
                </div>
              </div>
            </div>
          )
        })}
      </div>
    </Sheet>
  )
}

