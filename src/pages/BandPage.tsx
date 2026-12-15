import { useState } from 'react'
import { Link } from 'react-router-dom'
import InfoTip, { HelpRow } from '../components/InfoTip'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  createInvite, listInvites, revokeInvite, deleteBand, purgeBandMedia, setBandPublic, removeMember, setMemberInstrument, setMyInstrument, setMemberRole, transferOwnership, updateBand,
  type Member, type Placeholder,
} from '../lib/api'
import { instrumentOptions } from '../lib/identity'
import { safeSocials, socialLabels } from '../lib/links'
import { inviteLink } from '../lib/pendingInvite'
import { supabase } from '../lib/supabase'
import { useAuth } from '../store/useAuth'
import { useActiveBand, useBands } from '../store/useBandSession'
import Avatar from '../components/Avatar'
import BandForm from '../components/BandForm'
import BandMark from '../components/BandMark'
import BandNav from '../components/BandNav'
import BandOpenings from '../components/BandOpenings'
import BandMedia from '../components/BandMedia'
import BandLineupSettings from '../components/BandLineupSettings'
import { ask } from '../lib/confirm'
import Sheet from '../components/Sheet'
import ListSkeleton from '../components/Skeleton'
import { AddPlaceholderSheet, PlaceholderSheet, ReassignSection } from '../components/PlaceholderSheets'
import { useRoster } from '../lib/useRoster'

const roleLabel: Record<string, string> = { owner: 'Líder', admin: 'Admin', member: 'Integrante', guest: 'Invitado' }
const APP_URL = typeof window === 'undefined' ? '' : `${window.location.origin}${import.meta.env.BASE_URL}`

/** `view`: «members» (integrantes y búsquedas) o «settings» (datos, comunidad, logo y fotos, invitar y zona delicada). */
export default function BandPage({ view = 'members' }: { view?: 'members' | 'settings' }) {
  const settings = view === 'settings'
  const band = useActiveBand()
  const { bands, setActive } = useBands()
  const userId = useAuth((s) => s.session?.user.id)
  const qc = useQueryClient()
  const [editing, setEditing] = useState(false)
  const [member, setMember] = useState<Member | null>(null)
  const [code, setCode] = useState('')
  const [copied, setCopied] = useState(false)
  const [inviteKind, setInviteKind] = useState<'member' | number>('member') // number = días de acceso como invitado
  const [msg, setMsg] = useState('')
  const [publicBusy, setPublicBusy] = useState(false)

  const bandId = band?.id
  const { data: invites = [] } = useQuery({ queryKey: ['invites', bandId], queryFn: () => listInvites(bandId!), enabled: !!bandId && !!supabase && settings && (band?.role === 'owner' || band?.role === 'admin') })
  const revoke = useMutation({ mutationFn: (c: string) => revokeInvite(c), onSuccess: () => qc.invalidateQueries({ queryKey: ['invites', bandId] }), onError: () => setMsg('No se pudo anular el código. Intenta de nuevo.') })
  const { members, placeholders, people, isLoading } = useRoster(bandId)
  const [addingPh, setAddingPh] = useState(false)
  const [ph, setPh] = useState<Placeholder | null>(null)
  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: ['members', bandId] }), qc.invalidateQueries({ queryKey: ['bands'] })])

  const save = useMutation({ meta: { own: true },
    mutationFn: (d: Parameters<typeof updateBand>[1]) => updateBand(bandId!, d),
    onSuccess: refresh,
  })

  if (!band || !supabase) {
    return (
      <>
        <div className="page-head"><span className="eyebrow">Modo demostración</span><h1 className="page-title">Banda</h1></div>
        <p className="notice">Ingresa con tu cuenta para administrar tu banda.</p>
      </>
    )
  }

  const isOwner = band.role === 'owner'
  const isAdmin = isOwner || band.role === 'admin'
  const socials = safeSocials(band.links)
  const others = bands.filter((b) => b.id !== band.id)

  async function invite() {
    setMsg('')
    try { setCode(await createInvite(band!.id, userId!, inviteKind === 'member' ? undefined : inviteKind)); void qc.invalidateQueries({ queryKey: ['invites', band!.id] }) } catch { setMsg('No pudimos crear el código. Intenta de nuevo.') }
  }
  const shareText = `Te invito a ${band.name} en Backline. Entra con este link, crea tu cuenta y quedas dentro de la banda: ${inviteLink(APP_URL, code)}
(Si te pide un código: ${code})`

  async function leave() {
    if (!(await ask({ title: `¿Salir de ${band!.name}?`, body: 'Dejas de ver su repertorio, setlists y agenda. Puedes volver con un código de invitación.', confirmLabel: 'Salir' }))) return
    try {
      await removeMember(band!.id, userId!)
      await qc.invalidateQueries({ queryKey: ['bands'] })
      if (others[0]) setActive(others[0].id)
    } catch { setMsg('No pudimos sacarte de la banda. Intenta de nuevo.') }
  }
  async function destroy() {
    if (!(await ask({ title: '¿Borrar la banda?', body: 'Se borran el repertorio, los setlists y la agenda para todos los integrantes. No se puede deshacer.', confirmLabel: 'Borrar la banda', typeToConfirm: band!.name }))) return
    try {
      await purgeBandMedia(band!.id).catch(() => {})
      await deleteBand(band!.id)
      await qc.invalidateQueries({ queryKey: ['bands'] })
      if (others[0]) setActive(others[0].id)
    } catch { setMsg('No pudimos borrar la banda. Intenta de nuevo.') }
  }

  return (
    <>
      <div className="page-head band-head" style={{ gridTemplateColumns: 'auto 1fr', alignItems: 'center', columnGap: 16 }}>
        <BandMark name={band.name} logoUrl={band.logoUrl} size="lg" />
        <div style={{ display: 'grid', gap: 4, minWidth: 0 }}>
          <span className="eyebrow">Banda · {roleLabel[band.role]}</span>
          <h1 className="page-title" style={{ fontSize: 'clamp(1.8rem, 8vw, 2.6rem)' }}>{band.name}</h1>
        </div>
      </div>
      <BandNav />
      <p className="page-sub" style={{ marginTop: 12 }}>{band.city || 'Sin ciudad'}</p>
      {band.genres.length > 0 && <div className="chips">{band.genres.map((g) => <span key={g} className="tag">{g}</span>)}</div>}
      {settings && band.bio && <p style={{ marginTop: 14, maxWidth: '60ch' }}>{band.bio}</p>}
      {settings && socials.length > 0 && (
        <div className="links-row" style={{ marginTop: 14 }}>
          {socials.map(([k, url]) => <a key={k} href={url} target="_blank" rel="noopener noreferrer">{socialLabels[k]}</a>)}
        </div>
      )}
      {settings && isAdmin && <button className="btn" style={{ marginTop: 16 }} onClick={() => setEditing(true)}>Editar datos de la banda</button>}
      {settings && isAdmin && !band.bio && socials.length === 0 && (
        <p className="notice" style={{ marginTop: 14 }}>Completa la banda con una descripción y sus redes: es lo que verá la gente cuando haya perfil público.</p>
      )}

      {settings && isAdmin && (
        <>
          <div className="section-title">Comunidad</div>
          <label className="check-row" style={{ alignItems: 'start' }}>
            <input type="checkbox" checked={band.isPublic} disabled={publicBusy} onChange={async (e) => {
              setPublicBusy(true); setMsg('')
              try { await setBandPublic(band.id, e.target.checked); await qc.invalidateQueries({ queryKey: ['bands'] }) } catch { setMsg('No pudimos cambiar la visibilidad. Intenta de nuevo.') }
              setPublicBusy(false)
            }} />
            <span>
              <b>Perfil público de la banda</b> <InfoTip label="Qué significa el perfil público" text="Las demás personas con cuenta podrán encontrarla en Comunidad y ver su logo, géneros, descripción, redes y fotos. El repertorio, los setlists, la agenda y las reservas siguen siendo solo de la banda. Los integrantes solo aparecen si ellos mismos activaron su perfil público." />
            </span>
          </label>
          {band.isPublic && <p className="li-sub" style={{ marginTop: 6 }}><Link to={`/explorar/bandas/${band.id}`} style={{ color: 'var(--amber)', fontWeight: 600 }}>Ver cómo la ven los demás</Link></p>}
        </>
      )}

      {settings && <BandMedia band={band} canEdit={isAdmin} />}
      {settings && isAdmin && supabase && <BandLineupSettings key={band.id} bandId={band.id} />}
      {!settings && isAdmin && <BandOpenings bandId={band.id} bandName={band.name} city={band.city ?? ''} isPublic={band.isPublic} />}

      {!settings && <div className="section-title">Integrantes · {members.length + placeholders.length}</div>}
      {!settings && (isLoading ? <ListSkeleton rows={3} /> : (
        <div className="list cols">
          {members.map((m) => {
            const me = m.profileId === userId
            return (
              <button key={m.profileId} className="li" onClick={() => setMember(m)} aria-label={`${m.name}, ${roleLabel[m.role]}. Ver opciones`}>
                <Avatar name={m.name} url={m.avatarUrl} />
                <div className="li-main">
                  <div className="li-title">{m.name}{me && <span className="sub"> · tú</span>}</div>
                  <div className="li-sub">{m.instrument ?? m.instruments[0] ?? 'Sin instrumento'}</div>
                </div>
                <span className={`tag ${m.role === 'owner' ? 'key' : ''}`}>{roleLabel[m.role]}{m.guestUntil ? ` · hasta ${new Date(`${m.guestUntil}T12:00:00-05:00`).toLocaleDateString('es-CO', { timeZone: 'America/Bogota', day: 'numeric', month: 'short' })}` : ''}</span>
              </button>
            )
          })}
          {placeholders.map((p) => (
            <button key={p.id} className="li" onClick={() => setPh(p)} aria-label={`${p.name}, sin cuenta. Ver opciones`}>
              <Avatar name={p.name} url={null} />
              <div className="li-main">
                <div className="li-title">{p.name}</div>
                <div className="li-sub">{p.instrument ?? 'Sin instrumento'}</div>
              </div>
              <span className="tag">Sin cuenta</span>
            </button>
          ))}
        </div>
      ))}
      {!settings && isAdmin && (
        <div className="row" style={{ marginTop: 10, flexWrap: 'wrap' }}>
          <button className="btn" onClick={() => setAddingPh(true)}>Agregar integrante sin cuenta</button>
          <InfoTip text="¿Alguien de la banda todavía no usa Backline? Agrégalo con su nombre: ya puedes asignarle canciones, anotaciones y equipo. Cuando cree su cuenta lo enlazas y todo pasa a él. También sirve para cambiar de bajista sin volver a asignar todo." />
        </div>
      )}

      {settings && isAdmin && (
        <>
          <div className="section-title">Invitar</div>
          <HelpRow text="El código sirve 7 días. Quien lo use entra a la banda según lo que elijas aquí." />
          <div className="seg" role="group" aria-label="Cómo entra quien use el código" style={{ marginBottom: 10 }}>
            <button type="button" className={inviteKind === 'member' ? 'active' : ''} aria-pressed={inviteKind === 'member'} onClick={() => { setInviteKind('member'); setCode('') }}>Integrante</button>
            <button type="button" className={inviteKind !== 'member' ? 'active' : ''} aria-pressed={inviteKind !== 'member'} onClick={() => { setInviteKind(7); setCode('') }}>Invitado de un toque</button>
          </div>
          {inviteKind !== 'member' && (
            <label className="field" style={{ marginBottom: 10 }}>Su acceso dura
              <select value={inviteKind} onChange={(e) => { setInviteKind(Number(e.target.value)); setCode('') }}>
                {[3, 7, 14, 30, 60].map((d) => <option key={d} value={d}>{d} días</option>)}
              </select>
              <InfoTip text="Ve el repertorio, los setlists, la agenda y su parte (afinación, notas y letras) en el modo escenario; confirma asistencia y escribe sus propias anotaciones. No edita nada más. Al vencer, sale solo de la banda." label="Qué puede hacer un invitado" />
            </label>
          )}
          <button className="btn" onClick={() => void invite()}>Generar código</button>
          {code && (
            <div className="card stack" style={{ marginTop: 12 }}>
              <div className="invite-code">{code}</div>
              <div className="row">
                <button className="btn grow" onClick={() => { navigator.clipboard.writeText(shareText).then(() => { setCopied(true); window.setTimeout(() => setCopied(false), 2000) }).catch(() => setMsg('No se pudo copiar. Mantén presionado el código para copiarlo.')) }}>{copied ? 'Copiado ✓' : 'Copiar mensaje'}</button>
                <a className="btn primary grow" href={`https://wa.me/?text=${encodeURIComponent(shareText)}`} target="_blank" rel="noopener noreferrer">WhatsApp</a>
              </div>
            </div>
          )}
          {invites.length > 0 && (
            <>
              <div className="li-sub" style={{ marginTop: 14 }}>Códigos activos · quien tenga el link puede entrar hasta que venza o lo anules</div>
              <div className="list">
                {invites.map((i) => (
                  <div key={i.code} className="li">
                    <div className="li-main">
                      <div className="li-title mono">{i.code}</div>
                      <div className="li-sub">{i.guestDays ? `Invitado ${i.guestDays} días` : 'Integrante'} · vence {new Date(i.expiresAt).toLocaleDateString('es-CO', { timeZone: 'America/Bogota', day: 'numeric', month: 'short' })}</div>
                    </div>
                    <button className="btn sm danger" disabled={revoke.isPending} onClick={async () => { if (await ask({ title: '¿Anular este código?', body: 'Nadie más podrá entrar con él. Quien ya entró sigue en la banda.', confirmLabel: 'Anular' })) revoke.mutate(i.code) }}>Anular</button>
                  </div>
                ))}
              </div>
            </>
          )}
        </>
      )}
      {msg && <p className="form-error" role="alert" style={{ marginTop: 12 }}>{msg}</p>}

      {settings && <div className="section-title">Zona delicada</div>}
      {settings && <div className="stack">
        {!isOwner && <button className="btn danger" onClick={() => void leave()}>Salir de la banda</button>}
        {isOwner && members.length > 1 && <p className="li-sub wrap">Eres el líder. Para salir, primero traspasa el liderazgo desde el perfil de otro integrante.</p>}
        {isOwner && <button className="btn danger" onClick={() => void destroy()}>Borrar la banda</button>}
      </div>}

      {editing && <BandForm band={band} onSave={(d) => save.mutateAsync(d)} onClose={() => setEditing(false)} />}
      {addingPh && <AddPlaceholderSheet bandId={band.id} onClose={() => setAddingPh(false)} />}
      {ph && <PlaceholderSheet bandId={band.id} placeholder={ph} accounts={members} canManage={isAdmin} onClose={() => setPh(null)} />}
      {member && (
        <MemberSheet
          people={people}
          member={member} me={member.profileId === userId} bandId={band.id} isOwner={isOwner} isAdmin={isAdmin}
          onClose={() => setMember(null)} onChanged={refresh}
        />
      )}
    </>
  )
}

function MemberSheet({ member, people, me, bandId, isOwner, isAdmin, onClose, onChanged }: {
  member: Member; people: Member[]; me: boolean; bandId: string; isOwner: boolean; isAdmin: boolean; onClose: () => void; onChanged: () => Promise<unknown>
}) {
  const [instrument, setInstrument] = useState(member.instrument ?? member.instruments[0] ?? '')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const canManage = isAdmin && !me && member.role !== 'owner'
  const canInstrument = me || isAdmin

  async function run(fn: () => Promise<unknown>, done = true) {
    setBusy(true)
    setErr('')
    try { await fn(); await onChanged(); if (done) onClose() } catch { setErr('No pudimos aplicar el cambio. Intenta de nuevo.') }
    setBusy(false)
  }

  return (
    <Sheet title={member.name} onClose={onClose} dismissOnBackdrop>
      <div className="row">
        <Avatar name={member.name} url={member.avatarUrl} size="lg" />
        <span className="eyebrow">{roleLabel[member.role]}</span>
      </div>

      {canInstrument && (
        <label className="field">Instrumento en esta banda
          <input list="instruments" value={instrument} onChange={(e) => setInstrument(e.target.value)} maxLength={40} placeholder="Guitarra" />
          <datalist id="instruments">{instrumentOptions.map((i) => <option key={i} value={i} />)}</datalist>
        </label>
      )}
      {canInstrument && (
        <button className="btn" disabled={busy} onClick={() => void run(() => (me ? setMyInstrument(bandId, instrument) : setMemberInstrument(bandId, member.profileId, instrument)), false)}>Guardar instrumento</button>
      )}

      {isAdmin && <ReassignSection bandId={bandId} from={member} people={people} onDone={onClose} />}

      {canManage && (
        <>
          <label className="field">Rol
            <select value={member.role} disabled={busy} onChange={(e) => void run(() => setMemberRole(bandId, member.profileId, e.target.value as 'admin' | 'member' | 'guest'))}>
              <option value="admin">Admin: administra la banda</option>
              <option value="member">Integrante: edita repertorio y agenda</option>
              <option value="guest">Invitado: solo ve y confirma asistencia</option>
            </select>
          </label>
          {isOwner && member.role !== 'guest' && (
            <button className="btn" disabled={busy} onClick={async () => (await ask({ title: `¿Traspasar el liderazgo a ${member.name}?`, body: 'Tú quedas como admin. Solo el nuevo líder podrá borrar la banda.', confirmLabel: 'Traspasar' })) && void run(() => transferOwnership(bandId, member.profileId))}>
              Traspasar liderazgo
            </button>
          )}
          <button className="btn danger" disabled={busy} onClick={async () => (await ask({ title: `¿Sacar a ${member.name} de la banda?`, confirmLabel: 'Sacar' })) && void run(() => removeMember(bandId, member.profileId))}>
            Sacar de la banda
          </button>
        </>
      )}
      {err && <p className="form-error" role="alert">{err}</p>}
    </Sheet>
  )
}
