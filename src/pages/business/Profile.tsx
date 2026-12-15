import { useState } from 'react'
import { Link } from 'react-router-dom'
import PageHead from '../../components/PageHead'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import LocationEditor from '../../components/LocationEditor'
import { VenueForm } from '../../components/VenueForms'
import VenueMedia from '../../components/VenueMedia'
import { ask } from '../../lib/confirm'
import { checkDeleteVenue, deleteVenue, kindLabel, listHours, listRooms, purgeVenueMedia, setAutoConfirm, setPublished, updateVenue } from '../../lib/venues'
import { useVenue } from './BusinessContext'
import PaymentSettings from './PaymentSettings'

// Perfil público del negocio, publicación y forma de recibir reservas.
export default function BusinessProfile() {
  const venue = useVenue()
  const qc = useQueryClient()
  const { data: rooms = [] } = useQuery({ queryKey: ['venue-rooms', venue.id], queryFn: () => listRooms(venue.id) })
  const { data: hours = [] } = useQuery({ queryKey: ['venue-hours', venue.id], queryFn: () => listHours(venue.id) })
  const [editing, setEditing] = useState(false)
  const [tab, setTab] = useState<'publicar' | 'cobro' | 'datos' | 'fotos'>('publicar')
  const [err, setErr] = useState('')
  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: ['my-venues'] }), qc.invalidateQueries({ queryKey: ['venue', venue.id] }), qc.invalidateQueries({ queryKey: ['venues'] })])

  const steps = [
    { label: 'Datos de la sala de ensayos (nombre, ciudad, contacto)', done: !!venue.name && !!venue.city },
    { label: 'Al menos una sala con su precio', done: rooms.length > 0 },
    { label: 'Horario de atención', done: hours.length > 0 },
  ]
  const ready = steps.every((s) => s.done)

  const publish = useMutation({
    mutationFn: (v: boolean) => setPublished(venue.id, v),
    onSuccess: refresh,
    onError: () => setErr('No pudimos cambiar la publicación. Intenta de nuevo.'),
  })

  const auto = useMutation({
    mutationFn: (on: boolean) => setAutoConfirm(venue.id, on),
    onSuccess: refresh,
    onError: () => setErr('No pudimos cambiar esa opción. Intenta de nuevo.'),
  })

  async function destroy() {
    if (!(await ask({ title: `¿Borrar ${venue.name}?`, body: 'Se borran la sala de ensayos, sus salas, horarios, fotos y reservas. No se puede deshacer.', confirmLabel: 'Borrar la sala de ensayos', typeToConfirm: venue.name }))) return
    try {
      await checkDeleteVenue(venue.id) // antes de borrar fotos: con reservas activas no se borra nada
      await purgeVenueMedia(venue.id).catch(() => {})
      await deleteVenue(venue.id)
      await refresh()
    } catch (e) { setErr(/reservas/i.test(String((e as Error).message)) ? 'Tiene reservas activas o devoluciones pendientes. Cancélalas o resuélvelas antes de borrar la sala.' : 'No pudimos borrar la sala de ensayos. Intenta de nuevo.') }
  }

  return (
    <>
      <PageHead eyebrow={`Mi negocio · ${venue.name}`} title="Perfil" info="Lo que ven las bandas de tu sala de ensayos: nombre, descripción, fotos, contacto y cómo se confirman las reservas." />
      <div className="seg profile-tabs" role="tablist" aria-label="Secciones del perfil">
        {([['publicar', 'Publicar'], ['cobro', 'Reservas y pagos'], ['datos', 'Datos'], ['fotos', 'Fotos']] as const).map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'active' : ''} onClick={() => setTab(k)}>{label}</button>
        ))}
      </div>
      {tab === 'publicar' && (
      <>
      <div className="section-title">Publicación</div>
      {!ready && (
        <div className="checklist">
          {steps.map((s) => (
            <div key={s.label} className={`check ${s.done ? 'done' : ''}`}>
              <span className="box" aria-hidden>{s.done ? '✓' : ''}</span>
              <span className="check-label">{s.label}</span>
            </div>
          ))}
        </div>
      )}
      <div className="stack" style={{ marginTop: 12 }}>
        {venue.isPublished
          ? <button className="btn" disabled={publish.isPending} onClick={() => publish.mutate(false)}>Dejar de publicar (ocultar la sala de ensayos)</button>
          : <button className="btn primary" disabled={!ready || publish.isPending} onClick={() => publish.mutate(true)}>{ready ? 'Publicar mi sala de ensayos' : 'Completa los pasos para publicar'}</button>}
        <p className="li-sub wrap">{venue.isPublished ? 'Tu sala de ensayos es visible para todas las personas con cuenta en Backline.' : 'Mientras no esté publicada, solo tú la ves.'}</p>
        <Link to={`/ensayaderos/${venue.id}`} className="link-btn" style={{ justifySelf: 'start' }}>Ver cómo la ven las bandas</Link>
      </div>
      </>
      )}

      {tab === 'cobro' && (
      <>
      <div className="section-title">Cómo reciben reservas</div>
      <label className="check-row" style={{ alignItems: 'start' }}>
        <input type="checkbox" checked={venue.autoConfirm} disabled={auto.isPending} onChange={(e) => auto.mutate(e.target.checked)} />
        <span>
          <b>Confirmar automáticamente</b><br />
          Si la franja está libre y dentro de tu horario, la reserva queda confirmada al instante y el ensayo aparece solo en la agenda de la banda. Tú no tienes que hacer nada; puedes cancelar cuando quieras.
          {!venue.autoConfirm && ' Ahora cada solicitud espera tu respuesta.'}
        </span>
      </label>

      <PaymentSettings venue={venue} />
      </>
      )}

      {tab === 'datos' && (
      <>
      <div className="section-title">Datos</div>
      <div className="kv">
        <span>Tipo</span><span className="readout">{kindLabel[venue.kind]}</span>
        <span>Nombre</span><span className="readout">{venue.name}</span>
        <span>Ciudad</span><span className="readout">{venue.city || '—'}</span>
        <span>WhatsApp</span><span className="readout">{venue.whatsapp || '—'}</span>
      </div>
      <button className="btn" style={{ marginTop: 12 }} onClick={() => setEditing(true)}>Editar datos</button>

      <LocationEditor venue={venue} />

      <div className="section-title">Zona delicada</div>
      <button className="btn danger" onClick={() => void destroy()}>Borrar mi sala de ensayos</button>
      </>
      )}

      {tab === 'fotos' && <VenueMedia venue={venue} canEdit />}
      {err && <p className="form-error" role="alert" style={{ marginTop: 10 }}>{err}</p>}

      {editing && <VenueForm venue={venue} onClose={() => setEditing(false)} onSave={async (d) => { await updateVenue(venue.id, d); await refresh() }} />}
    </>
  )
}
