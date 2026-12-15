import { supabase } from './supabase'
import type { BandLinks } from './api'
import type { Equipment } from './equipment'
import { notifyBooking } from './push'
import { processImage } from './image'
import type { Busy } from './slots'

const db = () => {
  if (!supabase) throw new Error('Supabase no configurado')
  return supabase
}
const BUCKET = 'venue-media'
const publicUrl = (path: string) => db().storage.from(BUCKET).getPublicUrl(path).data.publicUrl

export type VenueKind = 'rehearsal_room' | 'studio' | 'venue'
export const kindLabel: Record<VenueKind, string> = { rehearsal_room: 'Sala de ensayos', studio: 'Estudio de grabación', venue: 'Lugar de toques' }

export type Venue = {
  id: string; ownerId: string; kind: VenueKind; name: string; city: string; address: string; description: string
  amenities: string[]; whatsapp: string; links: BandLinks; bookingUrl: string
  logoPath: string | null; logoUrl: string | null; isPublished: boolean; autoConfirm: boolean
  lat: number | null; lng: number | null
  payRequired: boolean; payDepositPct: number | null; payHoldHours: number; cancelPolicy: string
}
export type Room = {
  id: string; venueId: string; name: string; capacity: number; pricePerHour: number; description: string
  widthM: number | null; lengthM: number | null; heightM: number | null
}
export type Hours = { weekday: number; opens: string; closes: string }
export type VenuePhoto = { id: string; path: string; url: string }
export type BookingStatus = 'requested' | 'confirmed' | 'rejected' | 'cancelled'
export type Booking = {
  id: string; venueId: string; roomId: string; bandId: string | null; status: BookingStatus
  startsAt: string; endsAt: string; note: string; responseNote: string
  contactName: string; contactPhone: string; source: 'app' | 'owner'
  venueName: string; venueCity: string; roomName: string; venueOwnerId: string
  totalAmount: number | null; depositAmount: number | null; payStatus: PayStatus; payDueAt: string | null; proofPath: string | null; payNote: string
}
export type PayStatus = 'not_required' | 'awaiting' | 'proof_sent' | 'paid' | 'refund_due' | 'refunded' | 'no_refund'

type VenueRow = {
  id: string; owner_id: string; kind: VenueKind; name: string; city: string; address: string; description: string | null
  amenities: string[]; whatsapp: string | null; links: BandLinks; booking_url: string | null; logo_path: string | null; is_published: boolean; auto_confirm: boolean
  lat: number | null; lng: number | null; pay_required: boolean; pay_deposit_pct: number | null; pay_hold_hours: number; cancel_policy: string | null
}
const toVenue = (r: VenueRow): Venue => ({
  id: r.id, ownerId: r.owner_id, kind: r.kind, name: r.name, city: r.city, address: r.address, description: r.description ?? '',
  amenities: r.amenities, whatsapp: r.whatsapp ?? '', links: r.links, bookingUrl: r.booking_url ?? '',
  logoPath: r.logo_path, logoUrl: r.logo_path ? publicUrl(r.logo_path) : null, isPublished: r.is_published, autoConfirm: r.auto_confirm, lat: r.lat, lng: r.lng,
  payRequired: r.pay_required, payDepositPct: r.pay_deposit_pct, payHoldHours: r.pay_hold_hours, cancelPolicy: r.cancel_policy ?? '',
})
const VENUE_COLS = 'id, owner_id, kind, name, city, address, description, amenities, whatsapp, links, booking_url, logo_path, is_published, auto_confirm, lat, lng, pay_required, pay_deposit_pct, pay_hold_hours, cancel_policy'

export async function listVenues(): Promise<Venue[]> {
  const { data, error } = await db().from('venues').select(VENUE_COLS).eq('is_published', true).order('name')
  if (error) throw error
  return (data as VenueRow[]).map(toVenue)
}

export async function myVenues(userId: string): Promise<Venue[]> {
  const { data, error } = await db().from('venues').select(VENUE_COLS).eq('owner_id', userId).order('created_at')
  if (error) throw error
  return (data as VenueRow[]).map(toVenue)
}

export async function getVenue(id: string): Promise<Venue | null> {
  const { data, error } = await db().from('venues').select(VENUE_COLS).eq('id', id).maybeSingle()
  if (error) throw error
  return data ? toVenue(data as VenueRow) : null
}

export type VenueDraft = { kind: VenueKind; name: string; city: string; address: string; description: string; amenities: string[]; whatsapp: string; links: BandLinks; bookingUrl: string }
const toPayload = (d: VenueDraft) => ({
  kind: d.kind, name: d.name.trim(), city: d.city.trim(), address: d.address.trim(), description: d.description.trim() || null,
  amenities: d.amenities, whatsapp: d.whatsapp.trim() || null, links: d.links, booking_url: d.bookingUrl.trim() || null,
})

export async function createVenue(d: VenueDraft): Promise<string> {
  const { data, error } = await db().from('venues').insert(toPayload(d)).select('id').single()
  if (error) throw error
  return data.id as string
}

export async function updateVenue(id: string, d: VenueDraft) {
  const { error } = await db().from('venues').update(toPayload(d)).eq('id', id)
  if (error) throw error
}

export async function setPublished(id: string, published: boolean) {
  const { error } = await db().from('venues').update({ is_published: published }).eq('id', id)
  if (error) throw error
}

export async function setAutoConfirm(id: string, on: boolean) {
  const { error } = await db().from('venues').update({ auto_confirm: on }).eq('id', id)
  if (error) throw error
}

/** Comprueba (sin borrar nada) que la sala se puede borrar; si tiene reservas por venir o devoluciones pendientes, lanza el motivo. */
export async function checkDeleteVenue(id: string) {
  const { error } = await db().rpc('check_delete_venue', { p_venue: id })
  if (error) throw error
}

export async function deleteVenue(id: string) {
  const { error } = await db().from('venues').delete().eq('id', id)
  if (error) throw error
}

// ───────── Salas y horarios ─────────
export async function listRooms(venueId: string): Promise<Room[]> {
  const { data, error } = await db().from('venue_rooms').select('id, venue_id, name, capacity, price_per_hour, description, width_m, length_m, height_m').eq('venue_id', venueId).order('created_at')
  if (error) throw error
  return (data as { id: string; venue_id: string; name: string; capacity: number; price_per_hour: number; description: string | null; width_m: number | null; length_m: number | null; height_m: number | null }[]).map((r) => ({
    id: r.id, venueId: r.venue_id, name: r.name, capacity: r.capacity, pricePerHour: r.price_per_hour, description: r.description ?? '',
    widthM: r.width_m, lengthM: r.length_m, heightM: r.height_m,
  }))
}

export async function saveRoom(venueId: string, r: Omit<Room, 'venueId'>) {
  const { error } = await db().from('venue_rooms').upsert({
    id: r.id, venue_id: venueId, name: r.name.trim(), capacity: r.capacity, price_per_hour: r.pricePerHour, description: r.description.trim() || null,
    width_m: r.widthM, length_m: r.lengthM, height_m: r.heightM,
  })
  if (error) throw error
}

export async function deleteRoom(id: string) {
  const { error } = await db().from('venue_rooms').delete().eq('id', id)
  if (error) throw error
}

export async function listHours(venueId: string): Promise<Hours[]> {
  const { data, error } = await db().from('venue_hours').select('weekday, opens, closes').eq('venue_id', venueId)
  if (error) throw error
  return data as Hours[]
}

/** Reemplaza el horario semanal completo. */
export async function saveHours(venueId: string, rows: Hours[]) {
  // Una sola operación en la base: el horario se guarda entero o no se cambia (antes se borraba y luego se insertaba).
  const { error } = await db().rpc('save_venue_hours', { p_venue: venueId, p_rows: rows.map((h) => ({ weekday: h.weekday, opens: h.opens, closes: h.closes })) })
  if (error) throw error
}

// ───────── Fotos y logo ─────────
async function upload(path: string, blob: Blob) {
  const { error } = await db().storage.from(BUCKET).upload(path, blob, { contentType: blob.type, cacheControl: '31536000', upsert: false })
  if (error) throw error
}
const removeFiles = async (paths: string[]) => {
  if (!paths.length) return
  const { error } = await db().storage.from(BUCKET).remove(paths)
  if (error) throw error
}

export async function listVenuePhotos(venueId: string): Promise<VenuePhoto[]> {
  const { data, error } = await db().from('venue_photos').select('id, path').eq('venue_id', venueId).order('created_at', { ascending: false })
  if (error) throw error
  return (data as { id: string; path: string }[]).map((p) => ({ ...p, url: publicUrl(p.path) }))
}

export async function addVenuePhoto(venueId: string, blob: Blob, ext: string) {
  const path = `${venueId}/photos/${crypto.randomUUID()}.${ext}`
  await upload(path, blob)
  const { error } = await db().from('venue_photos').insert({ venue_id: venueId, path })
  if (error) {
    await removeFiles([path]).catch(() => {})
    throw error
  }
}

export async function deleteVenuePhoto(p: VenuePhoto) {
  const { error } = await db().from('venue_photos').delete().eq('id', p.id)
  if (error) throw error
  await removeFiles([p.path]).catch(() => {})
}

export async function setVenueLogo(venueId: string, blob: Blob, ext: string, previous: string | null) {
  const path = `${venueId}/logo-${Date.now()}.${ext}`
  await upload(path, blob)
  const { error } = await db().from('venues').update({ logo_path: path }).eq('id', venueId)
  if (error) {
    await removeFiles([path]).catch(() => {})
    throw error
  }
  if (previous) await removeFiles([previous]).catch(() => {})
}

export async function clearVenueLogo(venueId: string, previous: string | null) {
  const { error } = await db().from('venues').update({ logo_path: null }).eq('id', venueId)
  if (error) throw error
  if (previous) await removeFiles([previous]).catch(() => {})
}

export async function purgeVenueMedia(venueId: string) {
  const store = db().storage.from(BUCKET)
  const [root, photos] = await Promise.all([store.list(venueId, { limit: 100 }), store.list(`${venueId}/photos`, { limit: 100 })])
  await removeFiles([
    ...(root.data ?? []).filter((f) => f.id).map((f) => `${venueId}/${f.name}`),
    ...(photos.data ?? []).filter((f) => f.id).map((f) => `${venueId}/photos/${f.name}`),
  ])
}

// ───────── Reservas ─────────
export async function roomBusy(roomId: string, from: Date, to: Date): Promise<Busy[]> {
  const { data, error } = await db().rpc('room_busy', { p_room: roomId, p_from: from.toISOString(), p_to: to.toISOString() })
  if (error) throw error
  return data as Busy[]
}

export async function requestBooking(v: { roomId: string; start: Date; end: Date; bandId: string | null; note: string; phone: string; accepted?: boolean }): Promise<string> {
  const { data, error } = await db().rpc('request_booking', {
    p_room: v.roomId, p_start: v.start.toISOString(), p_end: v.end.toISOString(), p_band: v.bandId, p_note: v.note || null, p_phone: v.phone || null, p_accepted: !!v.accepted,
  })
  if (error) throw error
  void notifyBooking(data as string)
  return data as string
}

export async function respondBooking(id: string, status: 'confirmed' | 'rejected', note: string) {
  const { error } = await db().rpc('respond_booking', { p_id: id, p_status: status, p_note: note || null })
  if (error) throw error
  void notifyBooking(id)
}

/** El dueño registra una reserva que le llegó por WhatsApp o llamada: queda confirmada y la franja se bloquea. */
export async function ownerBooking(v: { roomId: string; start: Date; end: Date; label: string; phone: string; note: string }): Promise<string> {
  const { data, error } = await db().rpc('owner_booking', {
    p_room: v.roomId, p_start: v.start.toISOString(), p_end: v.end.toISOString(), p_label: v.label, p_phone: v.phone || null, p_note: v.note || null,
  })
  if (error) throw error
  return data as string
}

export async function cancelBooking(id: string) {
  const { error } = await db().rpc('cancel_booking', { p_id: id })
  if (error) throw error
  void notifyBooking(id)
}

type BookingRow = {
  id: string; venue_id: string; room_id: string; band_id: string | null; status: BookingStatus; starts_at: string; ends_at: string
  note: string | null; response_note: string | null; contact_name: string; contact_phone: string | null; source: 'app' | 'owner'
  total_amount: number | null; deposit_amount: number | null; pay_status: PayStatus; pay_due_at: string | null; proof_path: string | null; pay_note: string | null
}
const BOOKING_COLS = 'id, venue_id, room_id, band_id, status, starts_at, ends_at, note, response_note, contact_name, contact_phone, source, total_amount, deposit_amount, pay_status, pay_due_at, proof_path, pay_note'

async function hydrate(rows: BookingRow[]): Promise<Booking[]> {
  if (!rows.length) return []
  const venueIds = [...new Set(rows.map((r) => r.venue_id))]
  const roomIds = [...new Set(rows.map((r) => r.room_id))]
  const [v, r] = await Promise.all([
    db().from('venues').select('id, name, city, owner_id').in('id', venueIds),
    db().from('venue_rooms').select('id, name').in('id', roomIds),
  ])
  const venues = new Map((v.data ?? []).map((x: { id: string; name: string; city: string; owner_id: string }) => [x.id, x]))
  const rooms = new Map((r.data ?? []).map((x: { id: string; name: string }) => [x.id, x.name]))
  return rows.map((b) => ({
    id: b.id, venueId: b.venue_id, roomId: b.room_id, bandId: b.band_id, status: b.status, startsAt: b.starts_at, endsAt: b.ends_at,
    note: b.note ?? '', responseNote: b.response_note ?? '', contactName: b.contact_name, contactPhone: b.contact_phone ?? '', source: b.source,
    totalAmount: b.total_amount, depositAmount: b.deposit_amount, payStatus: b.pay_status, payDueAt: b.pay_due_at, proofPath: b.proof_path, payNote: b.pay_note ?? '',
    venueName: venues.get(b.venue_id)?.name ?? 'Sala de ensayos', venueCity: venues.get(b.venue_id)?.city ?? '', roomName: rooms.get(b.room_id) ?? '', venueOwnerId: venues.get(b.venue_id)?.owner_id ?? '',
  }))
}

/** Las que pedí yo o mis bandas (RLS decide), de las más próximas a las más lejanas. */
export async function myBookings(): Promise<Booking[]> {
  const { data, error } = await db().from('bookings').select(BOOKING_COLS).order('starts_at', { ascending: false }).limit(60)
  if (error) throw error
  return hydrate(data as BookingRow[])
}

export async function venueBookings(venueId: string): Promise<Booking[]> {
  const { data, error } = await db().from('bookings').select(BOOKING_COLS).eq('venue_id', venueId)
    // Solo lo reciente y lo futuro (más las devoluciones pendientes): con el tiempo, las 200 más viejas taparían las solicitudes nuevas.
    .or(`ends_at.gte.${new Date(Date.now() - 30 * 86400000).toISOString()},pay_status.eq.refund_due`)
    .order('starts_at', { ascending: true }).limit(300)
  if (error) throw error
  return hydrate(data as BookingRow[])
}

// ───────── Pagos de reservas (el dinero va directo al dueño; Backline solo guarda el comprobante) ─────────
export type PayInfo = { nequi: string; breb: string; link: string; notes: string }
export type PaySettings = { required: boolean; nequi: string; breb: string; link: string; notes: string; depositPct: number | null; holdHours: number; legalName: string; taxId: string; cancelPolicy: string }
export type LegalInfo = { legalName: string; taxId: string }

/** Nombre legal y documento de la sala, para quien va a reservar. */
export async function venueLegalInfo(venueId: string): Promise<LegalInfo | null> {
  const { data, error } = await db().rpc('venue_legal_info', { p_venue: venueId })
  if (error) throw error
  const r = (data as { legal_name: string | null; tax_id: string | null }[])[0]
  return r ? { legalName: r.legal_name ?? '', taxId: r.tax_id ?? '' } : null
}

export async function bookingPayInfo(bookingId: string): Promise<PayInfo | null> {
  const { data, error } = await db().rpc('booking_pay_info', { p_id: bookingId })
  if (error) throw error
  const r = (data as { nequi: string | null; breb: string | null; link: string | null; notes: string | null }[])[0]
  return r ? { nequi: r.nequi ?? '', breb: r.breb ?? '', link: r.link ?? '', notes: r.notes ?? '' } : null
}

export async function getPaySettings(venueId: string): Promise<PaySettings> {
  const { data, error } = await db().rpc('my_pay_settings', { p_venue: venueId })
  if (error) throw error
  const r = (data as { required: boolean; nequi: string | null; breb: string | null; link: string | null; notes: string | null; deposit_pct: number | null; hold_hours: number; legal_name: string | null; tax_id: string | null; cancel_policy: string | null }[])[0]
  return { required: r?.required ?? false, nequi: r?.nequi ?? '', breb: r?.breb ?? '', link: r?.link ?? '', notes: r?.notes ?? '', depositPct: r?.deposit_pct ?? null, holdHours: r?.hold_hours ?? 24, legalName: r?.legal_name ?? '', taxId: r?.tax_id ?? '', cancelPolicy: r?.cancel_policy ?? '' }
}

export async function savePaySettings(venueId: string, p: PaySettings) {
  const { error } = await db().from('venues').update({
    pay_required: p.required, pay_nequi: p.nequi.trim() || null, pay_breb: p.breb.trim() || null, pay_link: p.link.trim() || null,
    pay_notes: p.notes.trim() || null, pay_deposit_pct: p.depositPct, pay_hold_hours: p.holdHours,
    legal_name: p.legalName.trim() || null, tax_id: p.taxId.trim() || null, cancel_policy: p.cancelPolicy.trim() || null,
  }).eq('id', venueId)
  if (error) throw error
}

const PROOF_BUCKET = 'payment-proofs'
/** El cliente sube la foto del comprobante (se reduce en el dispositivo) y la deja adjunta a su reserva. */
export async function attachProof(userId: string, bookingId: string, file: File) {
  const img = await processImage(file, { maxSide: 1600, quality: 0.8 })
  const path = `${userId}/${bookingId}/${crypto.randomUUID()}.${img.ext}`
  const up = await db().storage.from(PROOF_BUCKET).upload(path, img.blob, { contentType: img.blob.type, cacheControl: '3600', upsert: false })
  if (up.error) throw up.error
  const { error } = await db().rpc('attach_payment_proof', { p_id: bookingId, p_path: path })
  if (error) { await db().storage.from(PROOF_BUCKET).remove([path]).catch(() => {}); throw error }
  void notifyBooking(bookingId)
}

export async function proofUrl(path: string): Promise<string | null> {
  const { data } = await db().storage.from(PROOF_BUCKET).createSignedUrl(path, 600)
  return data?.signedUrl ?? null
}

export async function reviewPayment(id: string, action: 'paid' | 'reject' | 'refunded' | 'no_refund', note = '') {
  const { data, error } = await db().rpc('review_payment', { p_id: id, p_action: action, p_note: note || null })
  if (error) throw error
  // Supabase no permite borrar archivos con SQL: la base devuelve la ruta del comprobante rechazado y se borra aquí con la API de Storage.
  if (action === 'reject' && typeof data === 'string' && data) await db().storage.from(PROOF_BUCKET).remove([data]).catch(() => {})
  void notifyBooking(id)
}

/** ¿El plazo para pagar ya venció? (la base lo cancela sola; esto solo evita mostrar un contador en cero). */
export const payExpired = (b: Pick<Booking, 'payStatus' | 'payDueAt'>, now = Date.now()) => b.payStatus === 'awaiting' && !!b.payDueAt && new Date(b.payDueAt).getTime() < now

/** Mensaje claro para los errores que lanza la base. */
export function bookingError(e: unknown): string {
  const m = String((e as { message?: string })?.message ?? e)
  if (/ocupada|bookings_sin_solape|conflicting key/i.test(m)) return 'Esa franja ya está ocupada. Elige otra.'
  if (/anticipación/i.test(m)) return 'Esa franja empieza muy pronto: pide con al menos una hora de anticipación.'
  if (/cerrada|fuera del horario/i.test(m)) return 'La sala de ensayos no atiende en ese horario.'
  if (/demasiadas solicitudes/i.test(m)) return 'Tienes muchas solicitudes pendientes. Espera a que respondan alguna.'
  if (/falta el nombre/i.test(m)) return 'Escribe el nombre de quien reservó.'
  if (/ya pasó|muy lejos/i.test(m)) return 'Esa fecha no es válida.'
  if (/duración/i.test(m)) return 'La duración debe estar entre 30 minutos y 12 horas.'
  if (/propia sala/i.test(m)) return 'No puedes reservar en tu propia sala de ensayos desde aquí.'
  if (/ya empezó|menos de 20 minutos/i.test(m)) return 'Esa reserva ya empezó o empieza en minutos: no alcanza para confirmarla con plazo de pago. Recházala o pide una nueva.'
  if (/no está pendiente|ya no se puede/i.test(m)) return 'Esa reserva ya cambió. Recarga para ver su estado.'
  if (/aceptar las condiciones/i.test(m)) return 'Marca que leíste y aceptas las condiciones de pago para poder reservar.'
  if (/mayores de edad/i.test(m)) return 'Las reservas con pago son solo para mayores de edad.'
  if (/ya no espera un pago|no hay un comprobante|no está confirmada|devolución pendiente/i.test(m)) return 'Esa reserva ya cambió (puede que venció el plazo de pago). Recarga para ver su estado.'
  if (/no disponible/i.test(m)) return 'Esa sala de ensayos o esa sala ya no está disponible.'
  return 'No pudimos completar la reserva. Intenta de nuevo.'
}

/** Precio más bajo por hora de cada sala de ensayos (para mostrar "desde $X"). */
export async function minPrices(venueIds: string[]): Promise<Record<string, number>> {
  if (!venueIds.length) return {}
  const { data, error } = await db().from('venue_rooms').select('venue_id, price_per_hour').in('venue_id', venueIds)
  if (error) throw error
  const out: Record<string, number> = {}
  for (const r of data as { venue_id: string; price_per_hour: number }[]) {
    if (r.price_per_hour > 0) out[r.venue_id] = Math.min(out[r.venue_id] ?? Infinity, r.price_per_hour)
  }
  return out
}

// ───────── Calendario de Google por sala ─────────
export type CalendarSource = { roomId: string; url: string; lastSyncedAt: string | null; lastStatus: 'ok' | 'error' | null; lastError: string; blocks: number }

export async function listCalendarSources(venueId: string): Promise<CalendarSource[]> {
  const { data, error } = await db().from('room_calendar_sources').select('room_id, url, last_synced_at, last_status, last_error, blocks_count').eq('venue_id', venueId)
  if (error) throw error
  type Row = { room_id: string; url: string; last_synced_at: string | null; last_status: 'ok' | 'error' | null; last_error: string | null; blocks_count: number }
  return (data as Row[]).map((r) => ({ roomId: r.room_id, url: r.url, lastSyncedAt: r.last_synced_at, lastStatus: r.last_status, lastError: r.last_error ?? '', blocks: r.blocks_count }))
}

export async function saveCalendarSource(venueId: string, roomId: string, url: string) {
  const existing = await db().from('room_calendar_sources').select('room_id').eq('room_id', roomId).maybeSingle()
  if (existing.error) throw existing.error
  const res = existing.data
    ? await db().from('room_calendar_sources').update({ url }).eq('room_id', roomId)
    : await db().from('room_calendar_sources').insert({ room_id: roomId, venue_id: venueId, url })
  if (res.error) throw res.error
}

export async function removeCalendarSource(roomId: string) {
  const { error } = await db().from('room_calendar_sources').delete().eq('room_id', roomId)
  if (error) throw error
}

/** Pide leer los calendarios de la sala de ensayos. Si falla no importa: se usa lo último que se leyó. Devuelve cuántos se actualizaron. */
export async function syncCalendars(venueId: string, force = false): Promise<number> {
  try {
    const { data } = await db().functions.invoke('sync-calendars', { body: { venue_id: venueId, force } })
    return (data as { synced?: number } | null)?.synced ?? 0
  } catch { return 0 }
}

// ───────── Equipo de cada sala ─────────
type EquipRow = {
  id: string; room_id: string | null; kind: Equipment['kind']; title: string | null; quantity: number; format: Equipment['format']
  brand: string | null; model: string | null; channels: number | null; details: string | null
  included: boolean; extra_price: number | null; extra_unit: Equipment['extraUnit']
}
const EQUIP_COLS = 'id, room_id, kind, title, quantity, format, brand, model, channels, details, included, extra_price, extra_unit'

/** Todo el equipo de todas las salas de una sala de ensayos, en una sola consulta. */
export async function listEquipment(venueId: string): Promise<Equipment[]> {
  const { data, error } = await db().from('room_equipment').select(EQUIP_COLS).eq('venue_id', venueId).order('created_at')
  if (error) throw error
  return (data as EquipRow[]).map((r) => ({
    id: r.id, roomId: r.room_id, kind: r.kind, title: r.title ?? '', quantity: r.quantity, format: r.format,
    brand: r.brand ?? '', model: r.model ?? '', channels: r.channels, details: r.details ?? '',
    included: r.included, extraPrice: r.extra_price, extraUnit: r.extra_unit,
  }))
}

export async function saveEquipment(venueId: string, e: Equipment, isNew: boolean) {
  const body = {
    kind: e.kind, title: e.kind === 'other' ? e.title.trim() || null : null, quantity: e.quantity, format: e.format,
    brand: e.brand.trim() || null, model: e.model.trim() || null, channels: e.channels, details: e.details.trim() || null,
    included: e.included, extra_price: e.included ? null : e.extraPrice, extra_unit: e.extraUnit,
  }
  const res = isNew
    ? await db().from('room_equipment').insert({ room_id: e.roomId, venue_id: venueId, ...body })
    : await db().from('room_equipment').update(body).eq('id', e.id)
  if (res.error) throw res.error
}

/** Guarda de una vez todo el equipo de una sala (o el alquiler del ensayadero si `roomId` es null): crea, cambia y quita. */
export async function saveEquipmentBatch(venueId: string, roomId: string | null, rows: Equipment[], removeIds: string[]) {
  for (const id of removeIds) { const { error } = await db().from('room_equipment').delete().eq('id', id); if (error) throw error }
  for (const [i, e] of rows.entries()) {
    const body = {
      kind: e.kind, title: e.kind === 'other' ? e.title.trim() || null : null, quantity: e.quantity, format: e.format,
      brand: e.brand.trim() || null, model: e.model.trim() || null, channels: e.channels, details: e.details.trim() || null,
      included: roomId !== null, extra_price: roomId !== null ? null : e.extraPrice, extra_unit: e.extraUnit,
    }
    const res = e.isNew
      ? await db().from('room_equipment').insert({ room_id: roomId, venue_id: venueId, ...body })
      : await db().from('room_equipment').update(body).eq('id', e.id)
    if (res.error) throw res.error
    void i
  }
}

/** Copia el equipo incluido de una sala a otras (reemplaza lo que tuvieran). */
export async function copyIncluded(venueId: string, from: Equipment[], toRoomIds: string[]) {
  for (const rid of toRoomIds) {
    const { error: delErr } = await db().from('room_equipment').delete().eq('venue_id', venueId).eq('room_id', rid)
    if (delErr) throw delErr
    for (const e of from) {
      const { error } = await db().from('room_equipment').insert({
        room_id: rid, venue_id: venueId, kind: e.kind, title: e.title || null, quantity: e.quantity, format: e.format, brand: e.brand || null,
        model: e.model || null, channels: e.channels, details: e.details || null, included: true,
      })
      if (error) throw error
    }
  }
}

export async function deleteEquipment(id: string) {
  const { error } = await db().from('room_equipment').delete().eq('id', id)
  if (error) throw error
}

// ───────── Ubicación ─────────
export async function setLocation(venueId: string, lat: number | null, lng: number | null) {
  const { error } = await db().from('venues').update({ lat, lng }).eq('id', venueId)
  if (error) throw error
}

// ───────── Bloqueos del dueño (cierres, mejoras, eventos privados) ─────────
export type RoomBlock = { id: string; roomId: string | null; startsAt: string; endsAt: string; reason: string }

export async function listBlocks(venueId: string): Promise<RoomBlock[]> {
  const { data, error } = await db().from('room_blocks').select('id, room_id, starts_at, ends_at, reason').eq('venue_id', venueId).gt('ends_at', new Date().toISOString()).order('starts_at')
  if (error) throw error
  return (data as { id: string; room_id: string | null; starts_at: string; ends_at: string; reason: string | null }[]).map((r) => ({ id: r.id, roomId: r.room_id, startsAt: r.starts_at, endsAt: r.ends_at, reason: r.reason ?? '' }))
}

/** Bloquea un rango. Si ya hay reservas lanza `BlockConflict` con la cantidad; con `cancel` las cancela y devuelve sus ids. */
export class BlockConflict extends Error {
  count: number
  constructor(count: number) { super('conflicto'); this.count = count }
}
export async function addBlock(v: { venueId: string; roomId: string | null; start: Date; end: Date; reason: string; cancel?: boolean }): Promise<string[]> {
  const { data, error } = await db().rpc('add_room_block', { p_venue: v.venueId, p_room: v.roomId, p_start: v.start.toISOString(), p_end: v.end.toISOString(), p_reason: v.reason || null, p_cancel: !!v.cancel })
  if (error) {
    const m = /conflicto:(\d+)/.exec(error.message)
    if (m) throw new BlockConflict(Number(m[1]))
    throw error
  }
  const ids = (data as string[] | null) ?? []
  ids.forEach((id) => void notifyBooking(id))
  return ids
}

export async function removeBlock(id: string) {
  const { error } = await db().from('room_blocks').delete().eq('id', id)
  if (error) throw error
}

export type ExternalBusy = { startsAt: string; endsAt: string; ignored: boolean }
export async function listExternalBusy(roomId: string): Promise<ExternalBusy[]> {
  const { data, error } = await db().rpc('list_external_busy', { p_room: roomId })
  if (error) throw error
  return (data as { starts_at: string; ends_at: string; ignored: boolean }[]).map((r) => ({ startsAt: r.starts_at, endsAt: r.ends_at, ignored: r.ignored }))
}
export async function setExternalIgnored(roomId: string, e: ExternalBusy, ignored: boolean) {
  const { error } = await db().rpc('set_external_ignored', { p_room: roomId, p_start: e.startsAt, p_end: e.endsAt, p_ignored: ignored })
  if (error) throw error
}

/** Cierres de todo el negocio (vacaciones, remodelación…), solo fechas. */
export async function venueClosures(venueId: string): Promise<{ startsAt: string; endsAt: string }[]> {
  const { data, error } = await db().rpc('venue_closures', { p_venue: venueId })
  if (error) throw error
  return (data as { starts_at: string; ends_at: string }[]).map((r) => ({ startsAt: r.starts_at, endsAt: r.ends_at }))
}
