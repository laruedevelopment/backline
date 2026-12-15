import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { waLink } from '../lib/identity'
import { bogotaDate, buildSlots, formatDay, formatTime, money, todayBogota, weekdayOf, type Slot } from '../lib/slots'
import { bookingError, myBookings, requestBooking, venueLegalInfo, roomBusy, syncCalendars, type Hours, type Room, type Venue } from '../lib/venues'
import { useBands } from '../store/useBandSession'
import { useAuth } from '../store/useAuth'
import DayTimeline from './DayTimeline'
import PayPanel from './PayPanel'
import Sheet from './Sheet'

const APP_URL = typeof window === 'undefined' ? '' : `${window.location.origin}${import.meta.env.BASE_URL}`
const DURATIONS = [{ m: 60, l: '1 hora' }, { m: 90, l: '1 h 30' }, { m: 120, l: '2 horas' }, { m: 180, l: '3 horas' }, { m: 240, l: '4 horas' }]

const addDays = (date: string, n: number) => {
  const d = new Date(`${date}T12:00:00-05:00`)
  d.setUTCDate(d.getUTCDate() + n)
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(d)
}

type Props = { venue: Venue; rooms: Room[]; hours: Hours[]; initialRoomId?: string; onClose: () => void }

/** Pedir una franja: sala → día → duración → hora libre. La sala de ensayos confirma o rechaza (o se confirma sola). */
export default function BookingSheet({ venue, rooms, hours, initialRoomId, onClose }: Props) {
  const qc = useQueryClient()
  const { bands } = useBands()
  const userId = useAuth((s) => s.session?.user.id)
  const editableBands = bands.filter((b) => b.role !== 'guest')

  const today = todayBogota()
  const [roomId, setRoomId] = useState(initialRoomId ?? rooms[0]?.id ?? '')
  const [date, setDate] = useState(addDays(today, 1))
  const [minutes, setMinutes] = useState(120)
  const [slot, setSlot] = useState<Slot | null>(null)
  const [pickedBand, setBandId] = useState<string | null>(null)
  const bandId = pickedBand ?? editableBands[0]?.id ?? ''
  const [phone, setPhone] = useState('')
  const [note, setNote] = useState('')
  const [done, setDone] = useState(false)
  const [bookingId, setBookingId] = useState('')
  const [accepted, setAccepted] = useState(false)
  const [error, setError] = useState('')

  const room = rooms.find((r) => r.id === roomId)

  // Al abrir, se actualiza lo que la sala de ensayos tiene en su calendario (si lleva más de 5 minutos sin leerse).
  useEffect(() => {
    void syncCalendars(venue.id).then((n) => { if (n > 0) void qc.invalidateQueries({ queryKey: ['busy'] }) })
  }, [venue.id, qc])
  const day = hours.find((h) => h.weekday === weekdayOf(date))

  const { data: busy = [], isLoading } = useQuery({
    queryKey: ['busy', roomId, date],
    queryFn: () => roomBusy(roomId, bogotaDate(date, '00:00'), bogotaDate(date, '23:59')),
    enabled: !!roomId && !!day,
  })

  const slots = useMemo(() => (day ? buildSlots({ date, opens: day.opens, closes: day.closes, minutes, busy }) : []), [day, date, minutes, busy])
  const free = slots.filter((s) => s.free).length

  const book = useMutation({
    mutationFn: () => requestBooking({ roomId, start: slot!.start, end: slot!.end, bandId: bandId || null, note: note.trim(), phone: phone.trim(), accepted }),
    onSuccess: async (id) => {
      setBookingId(id)
      await Promise.all([qc.invalidateQueries({ queryKey: ['my-bookings'] }), qc.invalidateQueries({ queryKey: ['busy'] })])
      setDone(true)
    },
    onError: (e) => setError(bookingError(e)),
  })

  const total = room && slot ? Math.round((room.pricePerHour * minutes) / 60) : 0
  const charge = venue.payRequired && total > 0
  const { data: legal } = useQuery({ queryKey: ['venue-legal', venue.id], queryFn: () => venueLegalInfo(venue.id), enabled: venue.payRequired })
  const deposit = charge ? (venue.payDepositPct ? Math.round((total * venue.payDepositPct) / 100) : total) : 0
  const myBooking = useQuery({ queryKey: ['my-bookings'], queryFn: myBookings, enabled: done && !!bookingId })
  const created = myBooking.data?.find((x) => x.id === bookingId)
  const wa = venue.whatsapp && slot
    ? waLink(venue.whatsapp, `Hola, acabo de pedir ${room?.name} para el ${formatDay(slot.start)}, de ${formatTime(slot.start)} a ${formatTime(slot.end)}. Puedes confirmarla en Backline: ${APP_URL}mi-negocio`)
    : undefined

  function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!slot || book.isPending) return
    if (charge && !accepted) return setError('Marca que leíste y aceptas las condiciones de pago para poder reservar.')
    setError('')
    book.mutate()
  }

  if (done && slot) {
    return (
      <Sheet title={venue.autoConfirm ? '¡Reservada!' : 'Solicitud enviada'} onClose={onClose} dismissOnBackdrop>
        <p><b>{venue.name} · {room?.name}</b></p>
        <p>{formatDay(slot.start)}, de {formatTime(slot.start)} a {formatTime(slot.end)}</p>
        <p className="li-sub wrap">
          {venue.autoConfirm
            ? `Tu franja ya está confirmada${bandId ? ' y el ensayo quedó en la agenda de tu banda' : ''}. La sala de ensayos fue avisada.`
            : `La sala de ensayos responderá la solicitud. Verás el estado en «Mis reservas»${bandId ? ' y, cuando la confirmen, el ensayo aparecerá solo en la agenda de tu banda' : ''}.`}
        </p>
        {charge && venue.autoConfirm && created && <PayPanel b={created} />}
        {charge && !venue.autoConfirm && <p className="li-sub wrap">Cuando la sala confirme, te aparece en «Mis reservas» cómo pagar. Tendrás {venue.payHoldHours} horas para adjuntar el comprobante.</p>}
        <Link className="btn" to={`/explorar/amigos/${venue.ownerId}`} onClick={onClose}>Escribirles dentro de Backline</Link>
        {!venue.autoConfirm && wa && <a className="btn ghost" href={wa} target="_blank" rel="noopener noreferrer">O avisarles por WhatsApp</a>}
        <button className="btn primary" onClick={onClose}>Listo</button>
      </Sheet>
    )
  }

  return (
    <Sheet title="Reservar" onClose={onClose} onSubmit={submit}>
      <p className="li-sub wrap">{venue.name}</p>

      {rooms.length > 1 && (
        <label className="field">Sala
          <select value={roomId} onChange={(e) => { setRoomId(e.target.value); setSlot(null) }}>
            {rooms.map((r) => <option key={r.id} value={r.id}>{r.name} · hasta {r.capacity} personas · {money(r.pricePerHour)}{r.pricePerHour ? '/h' : ''}</option>)}
          </select>
        </label>
      )}
      <div className="grid-row">
        <label className="field grow">Día
          <input type="date" value={date} min={today} max={addDays(today, 120)} onChange={(e) => { setDate(e.target.value); setSlot(null) }} required />
        </label>
        <label className="field grow">Duración
          <select value={minutes} onChange={(e) => { setMinutes(Number(e.target.value)); setSlot(null) }}>
            {DURATIONS.map((d) => <option key={d.m} value={d.m}>{d.l}</option>)}
          </select>
        </label>
      </div>

      <div>
        <div className="eyebrow" style={{ marginBottom: 8 }}>Horas disponibles</div>
        {!day && <p className="li-sub wrap">La sala de ensayos está cerrada ese día. Prueba con otro día.</p>}
        {day && isLoading && <p className="li-sub">Buscando franjas…</p>}
        {day && !isLoading && slots.length === 0 && <p className="li-sub wrap">No hay franjas de esa duración en el horario de ese día.</p>}
        {day && !isLoading && slots.length > 0 && free === 0 && <p className="li-sub wrap">Todo está ocupado ese día. Prueba con otro.</p>}
        {day && !isLoading && (
          <DayTimeline date={date} opens={day.opens} closes={day.closes}
            busy={busy.map((b) => ({ start: new Date(b.starts_at), end: new Date(b.ends_at) }))}
            chosen={slot ? { start: slot.start, end: slot.end } : null} />
        )}
        <div className="slots" role="group" aria-label="Horas disponibles" style={{ marginTop: 10 }}>
          {slots.map((s) => (
            <button key={s.start.toISOString()} type="button" className={`slot ${slot?.start.getTime() === s.start.getTime() ? 'on' : ''}`}
              disabled={!s.free} aria-pressed={slot?.start.getTime() === s.start.getTime()} aria-label={`${formatTime(s.start)} a ${formatTime(s.end)}${s.free ? '' : ', ocupada'}`}
              onClick={() => setSlot(s)}>
              {formatTime(s.start)}
            </button>
          ))}
        </div>
        {slot && <p className="notice" style={{ marginTop: 10 }}>{formatTime(slot.start)} a {formatTime(slot.end)}{total > 0 ? ` · ${money(total)} en total${charge ? '' : ' (se paga en la sala)'}` : ''}</p>}
        {slot && charge && (
          <p className="notice" style={{ marginTop: 8 }}>
            {deposit < total ? <>Pagas un anticipo de <b>{money(deposit)}</b> y el resto (<b>{money(total - deposit)}</b>) en la sala.</> : <>Se paga por adelantado: <b>{money(total)}</b>.</>}{' '}
            Después de reservar adjuntas aquí el comprobante en máximo <b>{venue.payHoldHours} horas</b>; si no, la reserva se cancela sola. Si ya lo enviaste y la sala no alcanza a revisarlo, tu reserva se mantiene.
          </p>
        )}
        {slot && charge && (
          <div className="card stack" style={{ marginTop: 8 }}>
            <div className="eyebrow">Antes de reservar</div>
            <p className="li-sub wrap">
              <b>Quién te presta el servicio:</b> {legal?.legalName || venue.name}{legal?.taxId ? ` (documento ${legal.taxId})` : ''}{venue.address ? ` · ${venue.address}` : ''}. Le pagas directamente a la sala: Backline no recibe ni devuelve ese dinero.
            </p>
            <p className="li-sub wrap"><b>Cancelación y devolución de la sala:</b> {venue.cancelPolicy || 'La sala no ha publicado su política. Pregúntale antes de pagar.'}</p>
            <p className="li-sub wrap"><b>Retracto:</b> es un ensayo con día y hora fijos; la ley exceptúa de retracto los servicios con fecha determinada. Lo que puedes cancelar y cuánto te devuelven lo dice la política de la sala.</p>
            <label className="check-row">
              <input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} />
              <span>He leído y acepto el precio, el plazo de pago y la política de cancelación de esta sala, y los <a href={`${APP_URL}terminos`} target="_blank" rel="noopener noreferrer">términos</a>.</span>
            </label>
          </div>
        )}
      </div>

      {editableBands.length > 0 && (
        <label className="field">A nombre de
          <select value={bandId} onChange={(e) => setBandId(e.target.value)}>
            {editableBands.map((b) => <option key={b.id} value={b.id}>{b.name} (se agrega a su agenda)</option>)}
            <option value="">Solo a mi nombre</option>
          </select>
        </label>
      )}
      <label className="field">Tu WhatsApp (opcional)
        <input type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={20} placeholder="300 123 4567" autoComplete="tel" />
      </label>
      <label className="field">Nota para la sala de ensayos (opcional)
        <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="Somos 4. Llevamos nuestra batería." />
      </label>
      <p className="li-sub wrap">Compartimos tu nombre{phone.trim() ? ' y tu teléfono' : ''} con la sala de ensayos para que pueda confirmarte. Backline no cobra ni recibe dinero: el pago va directo a la sala.{venue.autoConfirm ? ' Esta sala de ensayos confirma al instante.' : ''}</p>

      <div className="sheet-foot">
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="btn primary block" disabled={!slot || book.isPending || !userId || (charge && !accepted)}>{book.isPending ? 'Enviando…' : slot ? (venue.autoConfirm ? 'Reservar esta franja' : 'Pedir esta franja') : 'Elige una hora'}</button>
      </div>
    </Sheet>
  )
}
