import { supabase } from './supabase'
import { notifySocial } from './push'
import type { SetlistItem } from './setlistItems'
import { splitShift, type LineupSlot, type Song } from './song'
import { isMeter } from './meter'
import type { GearItem, GearKind, SongGear } from './myGear'

export type BandLinks = Partial<Record<'instagram' | 'facebook' | 'youtube' | 'spotify' | 'tiktok' | 'web', string>>
export type Band = {
  id: string; name: string; city: string | null; role: string; genres: string[]; bio: string | null; links: BandLinks
  logoPath: string | null; logoUrl: string | null; isPublic: boolean
}

const BUCKET = 'band-media'
const AVATARS = 'profile-media'
export const avatarUrl = (path: string | null | undefined) => (path ? db().storage.from(AVATARS).getPublicUrl(path).data.publicUrl : null)

const db = () => {
  if (!supabase) throw new Error('Supabase no configurado')
  return supabase
}

type SongRow = {
  id: string; band_id: string; title: string; artist: string; key: string; bpm: number; minutes: number; meter?: string | null
  status: Song['status']; tunings: Song['tunings']; key_changes: Song['keyChanges']
  guest: string | null; links: Song['links']; notes: string | null; lyrics?: string | null; instrument_notes: Record<string, string> | null
  lineup?: { instrument: string; profile_id?: string; guest?: string }[] | null
}

const fromRow = (r: SongRow): Song => ({
  id: r.id, title: r.title, artist: r.artist, key: r.key, bpm: r.bpm, minutes: r.minutes, status: r.status, meter: isMeter(r.meter) ? r.meter : undefined,
  tunings: r.tunings.map(splitShift), keyChanges: r.key_changes, guest: r.guest ?? undefined, links: r.links, notes: r.notes ?? undefined, lyrics: r.lyrics ?? undefined,
  instrumentNotes: r.instrument_notes && Object.keys(r.instrument_notes).length ? r.instrument_notes : undefined,
  lineup: r.lineup?.length ? r.lineup.map((l) => ({ instrument: l.instrument, profileId: l.profile_id, guest: l.guest })) : undefined,
})

// `lyrics` undefined = no se cargó (la lista no las trae): no se envía y la base conserva la que tiene. '' = la persona la borró.
const toRow = (bandId: string, s: Song) => ({
  id: s.id, band_id: bandId, title: s.title, artist: s.artist, key: s.key, bpm: s.bpm, minutes: s.minutes, meter: s.meter ?? '4/4', status: s.status,
  tunings: s.tunings, key_changes: s.keyChanges, guest: s.guest ?? null, links: s.links, notes: s.notes ?? null, instrument_notes: s.instrumentNotes ?? {},
  lineup: (s.lineup ?? []).map((l) => ({ instrument: l.instrument, ...(l.profileId ? { profile_id: l.profileId } : {}), ...(l.guest ? { guest: l.guest } : {}) })),
  ...(s.lyrics === undefined ? {} : { lyrics: s.lyrics.trim() ? s.lyrics : null }),
  updated_at: new Date().toISOString(),
})

const SONG_COLS = 'id, band_id, title, artist, key, bpm, minutes, meter, status, tunings, key_changes, guest, links, notes, instrument_notes, lineup, created_at'

const publicUrl = (path: string) => db().storage.from(BUCKET).getPublicUrl(path).data.publicUrl

export async function myBands(userId: string): Promise<Band[]> {
  const { data, error } = await db().from('band_members').select('role, guest_until, bands(id, name, city, genres, bio, links, logo_path, is_public)').eq('profile_id', userId)
  if (error) throw error
  type Row = { role: string; guest_until: string | null; bands: { id: string; name: string; city: string | null; genres: string[]; bio: string | null; links: BandLinks; logo_path: string | null; is_public: boolean } | null }
  // Un invitado con plazo vencido conserva su fila pero ya no ve la banda (llega null): no cuenta y no debe romper las demás.
  return (data as unknown as Row[]).filter((r): r is Row & { bands: NonNullable<Row['bands']> } => !!r.bands).map(({ role, bands: b }) => ({
    id: b.id, name: b.name, city: b.city, role, genres: b.genres, bio: b.bio, links: b.links,
    logoPath: b.logo_path, logoUrl: b.logo_path ? publicUrl(b.logo_path) : null, isPublic: b.is_public,
  }))
}

export async function createBand(name: string, city: string) {
  const { data, error } = await db().rpc('create_band', { p_name: name.trim(), p_city: city.trim() || null })
  if (error) throw error
  return data as string
}

export async function joinBand(code: string) {
  const { data, error } = await db().rpc('join_band', { p_code: code.trim().toLowerCase() })
  if (error) throw error
  return data as string
}

/** Código de invitación. Con `guestDays` la persona entra como invitada y su acceso vence solo pasado ese plazo. */
export async function createInvite(bandId: string, userId: string, guestDays?: number) {
  const row: { band_id: string; created_by: string; role?: string; guest_days?: number } = { band_id: bandId, created_by: userId }
  if (guestDays) { row.role = 'guest'; row.guest_days = guestDays }
  const { data, error } = await db().from('band_invites').insert(row).select('code').single()
  if (error) throw error
  return data.code as string
}

export type ActiveInvite = { code: string; guestDays: number | null; expiresAt: string }
/** Códigos de invitación que todavía sirven (para que el líder pueda anularlos). */
export async function listInvites(bandId: string): Promise<ActiveInvite[]> {
  const { data, error } = await db().from('band_invites').select('code, guest_days, expires_at').eq('band_id', bandId).gt('expires_at', new Date().toISOString()).order('expires_at', { ascending: false }).limit(20)
  if (error) throw error
  return (data as { code: string; guest_days: number | null; expires_at: string }[]).map((r) => ({ code: r.code, guestDays: r.guest_days, expiresAt: r.expires_at }))
}
export async function revokeInvite(code: string) {
  const { error } = await db().from('band_invites').delete().eq('code', code)
  if (error) throw error
}

export async function listSongs(bandId: string): Promise<Song[]> {
  const { data, error } = await db().from('songs').select(SONG_COLS).eq('band_id', bandId).order('created_at')
  if (error) throw error
  return (data as unknown as SongRow[]).map(fromRow)
}

/** Letras y acordes de las canciones de la banda que tienen (para el modo escenario). Aparte de la lista: pesan mucho. */
export async function listLyrics(bandId: string): Promise<Map<string, string>> {
  const { data, error } = await db().from('songs').select('id, lyrics').eq('band_id', bandId).not('lyrics', 'is', null)
  if (error) throw error
  return new Map((data as { id: string; lyrics: string }[]).map((r) => [r.id, r.lyrics]))
}

/** Letra de una sola canción (para editarla). */
export async function getLyrics(songId: string): Promise<string> {
  const { data, error } = await db().from('songs').select('lyrics').eq('id', songId).maybeSingle()
  if (error) throw error
  return (data as { lyrics: string | null } | null)?.lyrics ?? ''
}

export async function upsertSong(bandId: string, song: Song) {
  const { error } = await db().from('songs').upsert(toRow(bandId, song))
  if (error) throw error
}

export async function deleteSong(id: string) {
  const { error } = await db().from('songs').delete().eq('id', id)
  if (error) throw error
}

/** Persona que toca en este setlist sin ser de la banda (solo el nombre). */
export type SetlistGuest = { id: string; name: string }
export type Setlist = { id: string; name: string; songIds: string[]; items?: SetlistItem[]; spotifyUrl?: string; guests?: SetlistGuest[] }

export async function listSetlists(bandId: string): Promise<Setlist[]> {
  const { data, error } = await db().from('setlists').select('id, name, song_ids, spotify_url, items, guests').eq('band_id', bandId).order('created_at')
  if (error) throw error
  return (data as { id: string; name: string; song_ids: string[]; spotify_url: string | null; items: SetlistItem[] | null; guests: SetlistGuest[] | null }[]).map((r) => ({ id: r.id, name: r.name, songIds: r.song_ids, spotifyUrl: r.spotify_url ?? undefined, items: r.items ?? undefined, guests: r.guests?.length ? r.guests : undefined }))
}

export async function upsertSetlist(bandId: string, s: Setlist) {
  const { error } = await db().from('setlists').upsert({ id: s.id, band_id: bandId, name: s.name, song_ids: s.songIds, spotify_url: s.spotifyUrl ?? null, items: s.items ?? null, guests: s.guests ?? [], updated_at: new Date().toISOString() })
  if (error) throw error
}

export async function deleteSetlist(id: string) {
  const { error } = await db().from('setlists').delete().eq('id', id)
  if (error) throw error
}

export type Member = { profileId: string; name: string; role: string; instrument: string | null; instruments: string[]; avatarUrl: string | null; guestUntil?: string; noAccount?: boolean }

export async function listMembers(bandId: string): Promise<Member[]> {
  const { data, error } = await db().from('band_members').select('profile_id, role, instrument, guest_until, profiles(display_name, instruments, avatar_path)').eq('band_id', bandId).order('created_at')
  if (error) throw error
  return (data as unknown as { profile_id: string; role: string; instrument: string | null; guest_until: string | null; profiles: { display_name: string; instruments: string[]; avatar_path: string | null } | null }[]).map((m) => ({
    profileId: m.profile_id, name: m.profiles?.display_name || 'Integrante', role: m.role, instrument: m.instrument, instruments: m.profiles?.instruments ?? [], avatarUrl: avatarUrl(m.profiles?.avatar_path), guestUntil: m.guest_until ?? undefined,
  }))
}

// ───────── Anotaciones por músico (de cada canción) ─────────
export type MemberNote = { songId: string; profileId: string; note: string; updatedBy?: string }

export async function listMemberNotes(bandId: string): Promise<MemberNote[]> {
  const { data, error } = await db().from('song_member_notes').select('song_id, profile_id, note, updated_by').eq('band_id', bandId)
  if (error) throw error
  return (data as { song_id: string; profile_id: string; note: string; updated_by: string | null }[]).map((r) => ({ songId: r.song_id, profileId: r.profile_id, note: r.note, updatedBy: r.updated_by ?? undefined }))
}

/** Guarda la anotación de un integrante (la propia, o la de otro si quien guarda lidera la banda); vacía = borrarla. */
export async function saveMemberNote(bandId: string, songId: string, profileId: string, actorId: string, text: string) {
  const note = text.trim().slice(0, 500)
  if (!note) {
    const { error } = await db().from('song_member_notes').delete().eq('song_id', songId).eq('profile_id', profileId)
    if (error) throw error
    return
  }
  const change = { note, updated_at: new Date().toISOString(), updated_by: actorId }
  const update = () => db().from('song_member_notes').update(change).eq('song_id', songId).eq('profile_id', profileId).select('song_id')
  const first = await update()
  if (first.error) throw first.error
  if (first.data.length) return
  const { error: insErr } = await db().from('song_member_notes').insert({ song_id: songId, band_id: bandId, profile_id: profileId, ...change })
  if (!insErr) return
  // Otro guardado la creó justo antes (la clave ya existe): se actualiza.
  if (insErr.code !== '23505') throw insErr
  const retry = await update()
  if (retry.error) throw retry.error
}

export type RsvpStatus = 'yes' | 'maybe' | 'no'
export type BandEvent = {
  id: string; kind: 'rehearsal' | 'gig' | 'other'; title: string; place: string; startsAt: string
  setlistId: string | null; notes: string | null; rsvps: { profileId: string; status: RsvpStatus }[]
  /** Resumen escrito después del toque o ensayo. */
  recap?: string
}

export async function listEvents(bandId: string): Promise<BandEvent[]> {
  const { data, error } = await db().from('events')
    .select('id, kind, title, place, starts_at, setlist_id, notes, recap, event_rsvps(profile_id, status)')
    .eq('band_id', bandId).gte('starts_at', new Date(Date.now() - 120 * 86_400_000).toISOString()).order('starts_at')
  if (error) throw error
  type Row = { id: string; kind: BandEvent['kind']; title: string; place: string; starts_at: string; setlist_id: string | null; notes: string | null; recap: string | null; event_rsvps: { profile_id: string; status: RsvpStatus }[] }
  return (data as unknown as Row[]).map((r) => ({
    id: r.id, kind: r.kind, title: r.title, place: r.place, startsAt: r.starts_at, setlistId: r.setlist_id, notes: r.notes, recap: r.recap ?? undefined,
    rsvps: r.event_rsvps.map((x) => ({ profileId: x.profile_id, status: x.status })),
  }))
}

export async function saveRecap(eventId: string, text: string) {
  const { error } = await db().from('events').update({ recap: text.trim().slice(0, 2000) || null }).eq('id', eventId)
  if (error) throw error
}

export async function upsertEvent(bandId: string, e: Omit<BandEvent, 'rsvps' | 'recap'>) {
  const { error } = await db().from('events').upsert({
    id: e.id, band_id: bandId, kind: e.kind, title: e.title, place: e.place, starts_at: e.startsAt, setlist_id: e.setlistId, notes: e.notes,
  })
  if (error) throw error
}

export async function deleteEvent(id: string) {
  const { error } = await db().from('events').delete().eq('id', id)
  if (error) throw error
}

export async function setRsvp(eventId: string, userId: string, status: RsvpStatus) {
  const { error } = await db().from('event_rsvps').upsert({ event_id: eventId, profile_id: userId, status, updated_at: new Date().toISOString() })
  if (error) throw error
}

export type Profile = { displayName: string; instruments: string[]; city: string; bio: string; whatsapp: string; isPublic: boolean; avatarPath: string | null; avatarUrl: string | null }

export async function getProfile(userId: string): Promise<Profile> {
  const { data, error } = await db().from('profiles').select('display_name, instruments, city, bio, whatsapp, is_public, avatar_path').eq('id', userId).single()
  if (error) throw error
  return { displayName: data.display_name, instruments: data.instruments ?? [], city: data.city ?? '', bio: data.bio ?? '', whatsapp: data.whatsapp ?? '', isPublic: data.is_public, avatarPath: data.avatar_path ?? null, avatarUrl: avatarUrl(data.avatar_path) }
}

export async function updateProfile(userId: string, p: Omit<Profile, 'avatarPath' | 'avatarUrl'>) {
  const { error } = await db().from('profiles').update({
    display_name: p.displayName.trim(), instruments: p.instruments, city: p.city.trim() || null, bio: p.bio.trim() || null, whatsapp: p.whatsapp.trim() || null,
  }).eq('id', userId)
  if (error) throw error
}

/** Ruta nueva en cada subida: el enlace anterior no queda en caché. */
export async function setAvatar(userId: string, blob: Blob, ext: string, previous: string | null) {
  const path = `${userId}/avatar-${Date.now()}.${ext}`
  const { error: upErr } = await db().storage.from(AVATARS).upload(path, blob, { contentType: blob.type, cacheControl: '31536000', upsert: false })
  if (upErr) throw upErr
  const { error } = await db().from('profiles').update({ avatar_path: path }).eq('id', userId)
  if (error) {
    await db().storage.from(AVATARS).remove([path]).catch(() => {})
    throw error
  }
  if (previous) await db().storage.from(AVATARS).remove([previous]).catch(() => {})
}

export async function clearAvatar(userId: string, previous: string | null) {
  const { error } = await db().from('profiles').update({ avatar_path: null }).eq('id', userId)
  if (error) throw error
  if (previous) await db().storage.from(AVATARS).remove([previous]).catch(() => {})
}

/** Al borrar la cuenta: quita todo lo que haya en su carpeta de fotos. */
export async function purgeAvatars(userId: string) {
  const store = db().storage.from(AVATARS)
  const { data } = await store.list(userId, { limit: 100 })
  const paths = (data ?? []).filter((f) => f.id).map((f) => `${userId}/${f.name}`)
  if (paths.length) await store.remove(paths)
}

export async function updateBand(id: string, b: { name: string; city: string; genres: string[]; bio: string; links: BandLinks }) {
  const { error } = await db().from('bands').update({ name: b.name.trim(), city: b.city.trim() || null, genres: b.genres, bio: b.bio.trim() || null, links: b.links }).eq('id', id)
  if (error) throw error
}

export async function setMemberRole(bandId: string, profileId: string, role: 'admin' | 'member' | 'guest') {
  const { error } = await db().rpc('set_member_role', { p_band: bandId, p_to: profileId, p_role: role })
  if (error) throw error
}

export async function setMemberInstrument(bandId: string, profileId: string, instrument: string) {
  const { error } = await db().from('band_members').update({ instrument: instrument.trim() || null }).eq('band_id', bandId).eq('profile_id', profileId)
  if (error) throw error
}

export async function removeMember(bandId: string, profileId: string) {
  const { error } = await db().from('band_members').delete().eq('band_id', bandId).eq('profile_id', profileId)
  if (error) throw error
}

export async function transferOwnership(bandId: string, toProfileId: string) {
  const { error } = await db().rpc('transfer_ownership', { p_band: bandId, p_to: toProfileId })
  if (error) throw error
}

export async function deleteBand(id: string) {
  const { error } = await db().from('bands').delete().eq('id', id)
  if (error) throw error
}

/** Todo lo que la persona tiene en Backline, en un archivo JSON (derecho de acceso, Ley 1581). */
export async function exportMyData(): Promise<Blob> {
  const { data, error } = await db().rpc('export_my_data')
  if (error) throw error
  return new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
}

/** Comprueba (sin borrar nada) que la cuenta se puede borrar; si no, lanza «traspasa tus bandas…». */
export async function checkDeleteAccount() {
  const { error } = await db().rpc('check_delete_account')
  if (error) throw error
}

export async function deleteAccount() {
  const { error } = await db().rpc('delete_account')
  if (error) throw error
}

export async function setMyInstrument(bandId: string, instrument: string) {
  const { error } = await db().rpc('set_my_instrument', { p_band: bandId, p_instrument: instrument })
  if (error) throw error
}

// ───────── Logo y fotos de la banda (Storage) ─────────
export type BandPhoto = { id: string; path: string; url: string }

async function upload(path: string, blob: Blob) {
  const { error } = await db().storage.from(BUCKET).upload(path, blob, { contentType: blob.type, cacheControl: '31536000', upsert: false })
  if (error) throw error
}

const removeFiles = async (paths: string[]) => {
  if (!paths.length) return
  const { error } = await db().storage.from(BUCKET).remove(paths)
  if (error) throw error
}

/** Ruta nueva en cada subida: el enlace anterior no queda en caché y no hace falta invalidar nada. */
export async function setBandLogo(bandId: string, blob: Blob, ext: string, previous: string | null) {
  const path = `${bandId}/logo-${Date.now()}.${ext}`
  await upload(path, blob)
  const { error } = await db().from('bands').update({ logo_path: path }).eq('id', bandId)
  if (error) {
    await removeFiles([path]).catch(() => {})
    throw error
  }
  if (previous) await removeFiles([previous]).catch(() => {})
}

export async function clearBandLogo(bandId: string, previous: string | null) {
  const { error } = await db().from('bands').update({ logo_path: null }).eq('id', bandId)
  if (error) throw error
  if (previous) await removeFiles([previous]).catch(() => {})
}

export async function listPhotos(bandId: string): Promise<BandPhoto[]> {
  const { data, error } = await db().from('band_photos').select('id, path').eq('band_id', bandId).order('created_at', { ascending: false })
  if (error) throw error
  return (data as { id: string; path: string }[]).map((p) => ({ ...p, url: publicUrl(p.path) }))
}

export async function addPhoto(bandId: string, blob: Blob, ext: string) {
  const path = `${bandId}/photos/${crypto.randomUUID()}.${ext}`
  await upload(path, blob)
  const { error } = await db().from('band_photos').insert({ band_id: bandId, path })
  if (error) {
    await removeFiles([path]).catch(() => {})
    throw error
  }
}

export async function deletePhoto(photo: BandPhoto) {
  const { error } = await db().from('band_photos').delete().eq('id', photo.id)
  if (error) throw error
  await removeFiles([photo.path]).catch(() => {})
}

/** Borra todos los archivos de una banda (antes de borrar la banda o la cuenta de su único integrante). */
export async function purgeBandMedia(bandId: string) {
  const store = db().storage.from(BUCKET)
  const [root, photos] = await Promise.all([store.list(bandId, { limit: 100 }), store.list(`${bandId}/photos`, { limit: 100 })])
  const paths = [
    ...(root.data ?? []).filter((f) => f.id).map((f) => `${bandId}/${f.name}`),
    ...(photos.data ?? []).filter((f) => f.id).map((f) => `${bandId}/photos/${f.name}`),
  ]
  await removeFiles(paths)
}

// ───────── Visibilidad (perfil público opcional) ─────────
export async function setBandPublic(bandId: string, isPublic: boolean) {
  const { error } = await db().from('bands').update({ is_public: isPublic }).eq('id', bandId)
  if (error) throw error
}

/** Solo las personas mayores de edad pueden activarlo (lo exige la base de datos). */
/** Para cuentas anteriores al registro de edad: la persona declara una vez que es mayor de edad. */
export async function confirmAdult() {
  const { error } = await db().rpc('confirm_adult')
  if (error) throw error
}

export async function setProfilePublic(isPublic: boolean) {
  const { error } = await db().rpc('set_profile_public', { p_public: isPublic })
  if (error) throw error
}


// ───────── Comentarios por canción y chat de banda ─────────
export type Post = { id: string; profileId: string; body: string; createdAt: string }
type PostRow = { id: string; profile_id: string; body: string; created_at: string }
const fromPost = (r: PostRow): Post => ({ id: r.id, profileId: r.profile_id, body: r.body, createdAt: r.created_at })
const PAGE = 100

/** Últimos comentarios de una canción, del más viejo al más nuevo. */
export async function listSongComments(songId: string): Promise<Post[]> {
  const { data, error } = await db().from('song_comments').select('id, profile_id, body, created_at').eq('song_id', songId).order('created_at', { ascending: false }).limit(PAGE)
  if (error) throw error
  return (data as PostRow[]).map(fromPost).reverse()
}
export async function addSongComment(bandId: string, songId: string, userId: string, body: string) {
  const { error } = await db().from('song_comments').insert({ song_id: songId, band_id: bandId, profile_id: userId, body: body.trim().slice(0, 1000) })
  if (error) throw error
}
export async function deleteSongComment(id: string) {
  const { error } = await db().from('song_comments').delete().eq('id', id)
  if (error) throw error
}

/** Últimos mensajes del chat de la banda, del más viejo al más nuevo. */
export async function listMessages(bandId: string): Promise<Post[]> {
  const { data, error } = await db().from('band_messages').select('id, profile_id, body, created_at').eq('band_id', bandId).order('created_at', { ascending: false }).limit(PAGE)
  if (error) throw error
  return (data as PostRow[]).map(fromPost).reverse()
}
/** Mensajes anteriores a uno dado (para «Ver anteriores»), del más viejo al más nuevo. */
export async function listMessagesBefore(bandId: string, beforeIso: string): Promise<Post[]> {
  const { data, error } = await db().from('band_messages').select('id, profile_id, body, created_at').eq('band_id', bandId).lt('created_at', beforeIso).order('created_at', { ascending: false }).limit(PAGE)
  if (error) throw error
  return (data as PostRow[]).map(fromPost).reverse()
}
export const CHAT_PAGE = PAGE
export async function sendMessage(bandId: string, userId: string, body: string) {
  const { data, error } = await db().from('band_messages').insert({ band_id: bandId, profile_id: userId, body: body.trim().slice(0, 2000) }).select('id').single()
  if (error) throw error
  void notifySocial('band_message', data.id)
}
export async function deleteMessage(id: string) {
  const { error } = await db().from('band_messages').delete().eq('id', id)
  if (error) throw error
}
/** Marca el chat como leído hasta ahora. */
export async function markChatRead(bandId: string, userId: string) {
  const { error } = await db().from('band_chat_reads').upsert({ band_id: bandId, profile_id: userId, last_read_at: new Date().toISOString() }, { onConflict: 'band_id,profile_id' })
  if (error) throw error
}
/** Mensajes de otras personas que aún no leíste. */
export async function unreadMessages(bandId: string, userId: string): Promise<number> {
  const { data: read, error: e1 } = await db().from('band_chat_reads').select('last_read_at').eq('band_id', bandId).eq('profile_id', userId).maybeSingle()
  if (e1) throw e1
  const since = (read as { last_read_at: string } | null)?.last_read_at ?? new Date(0).toISOString()
  const { count, error } = await db().from('band_messages').select('id', { count: 'exact', head: true }).eq('band_id', bandId).neq('profile_id', userId).gt('created_at', since)
  if (error) throw error
  return count ?? 0
}

// ───────── Integrantes sin cuenta ─────────
export type Placeholder = { id: string; name: string; instrument: string | null }

export async function listPlaceholders(bandId: string): Promise<Placeholder[]> {
  const { data, error } = await db().from('band_placeholders').select('id, name, instrument').eq('band_id', bandId).order('created_at')
  if (error) throw error
  return data as Placeholder[]
}

export async function addPlaceholder(bandId: string, name: string, instrument: string) {
  const { error } = await db().from('band_placeholders').insert({ band_id: bandId, name: name.trim(), instrument: instrument.trim() || null })
  if (error) throw error
}

export async function updatePlaceholder(id: string, name: string, instrument: string) {
  const { error } = await db().from('band_placeholders').update({ name: name.trim(), instrument: instrument.trim() || null }).eq('id', id)
  if (error) throw error
}

export async function deletePlaceholder(id: string) {
  const { error } = await db().from('band_placeholders').delete().eq('id', id)
  if (error) throw error
}

/** Pasa todo lo asignado a una persona (quién toca, afinaciones propias, anotaciones y equipo) a otra de la misma banda. */
export async function reassignMember(bandId: string, from: string, to: string): Promise<{ canciones: number; anotaciones: number; equipo: number }> {
  const { data, error } = await db().rpc('reassign_member', { p_band: bandId, p_from: from, p_to: to })
  if (error) throw error
  return data as { canciones: number; anotaciones: number; equipo: number }
}

/** Formación por defecto de la banda («Quién toca»): sin invitados, solo instrumento y persona de la banda. */
export async function getDefaultLineup(bandId: string): Promise<LineupSlot[]> {
  const { data, error } = await db().from('band_defaults').select('lineup').eq('band_id', bandId).maybeSingle()
  if (error) throw error
  const rows = ((data as { lineup: { instrument: string; profile_id?: string }[] } | null)?.lineup ?? [])
  return rows.map((l) => ({ instrument: l.instrument, profileId: l.profile_id }))
}

export async function saveDefaultLineup(bandId: string, lineup: LineupSlot[]) {
  const rows = lineup.filter((l) => l.instrument.trim()).map((l) => ({ instrument: l.instrument.trim(), ...(l.profileId ? { profile_id: l.profileId } : {}) }))
  const { error } = await db().from('band_defaults').upsert({ band_id: bandId, lineup: rows, updated_at: new Date().toISOString() })
  if (error) throw error
}

/** Pone la formación en esas canciones. Conserva a los invitados que ya tenga cada una (los que no son de la banda). */
export async function applyLineupToSongs(songs: Song[], lineup: LineupSlot[]) {
  const base = lineup.filter((l) => l.instrument.trim()).map((l) => ({ instrument: l.instrument.trim(), ...(l.profileId ? { profile_id: l.profileId } : {}) }))
  for (let i = 0; i < songs.length; i += 10) {
    await Promise.all(songs.slice(i, i + 10).map(async (s) => {
      const guests = (s.lineup ?? []).filter((l) => !l.profileId && l.guest).map((l) => ({ instrument: l.instrument, guest: l.guest }))
      const { error } = await db().from('songs').update({ lineup: [...base, ...guests] }).eq('id', s.id)
      if (error) throw error
    }))
  }
}

// ── Mi equipo (privado: cada quien ve solo lo suyo) ──
type GearRow = { id: string; kind: GearKind; name: string; instrument: string; tuning: string; options: string[]; default_option: string; is_default: boolean; notes: string }
export async function listGear(): Promise<GearItem[]> {
  const { data, error } = await db().from('gear_items').select('id, kind, name, instrument, tuning, options, default_option, is_default, notes').order('created_at')
  if (error) throw error
  return (data as GearRow[]).map(({ default_option, is_default, ...r }) => ({ ...r, defaultOption: default_option, isDefault: is_default }))
}

/** Crea o actualiza. Solo un instrumento de cada tipo queda como «el que uso normalmente». */
export async function saveGear(item: Omit<GearItem, 'id'> & { id?: string }) {
  const row = { kind: item.kind, name: item.name.trim().slice(0, 40), instrument: item.instrument, tuning: item.tuning.trim().slice(0, 30), options: item.options, default_option: item.defaultOption, is_default: item.isDefault, notes: item.notes.trim().slice(0, 200) }
  if (item.isDefault) {
    const { error } = await db().from('gear_items').update({ is_default: false }).eq('kind', 'instrumento').eq('instrument', item.instrument)
    if (error) throw error
  }
  const { error } = item.id ? await db().from('gear_items').update(row).eq('id', item.id) : await db().from('gear_items').insert(row)
  if (error) throw error
}

export async function deleteGear(id: string) {
  const { error } = await db().from('gear_items').delete().eq('id', id)
  if (error) throw error
}

export async function listSongGear(): Promise<Record<string, SongGear>> {
  const { data, error } = await db().from('song_gear').select('song_id, settings')
  if (error) throw error
  return Object.fromEntries((data as { song_id: string; settings: SongGear }[]).map((r) => [r.song_id, r.settings]))
}

/** Sin nada marcado no se guarda fila: la canción vuelve a «lo normal». */
export async function saveSongGear(songId: string, profileId: string, settings: SongGear) {
  const { error } = Object.keys(settings).length
    ? await db().from('song_gear').upsert({ song_id: songId, profile_id: profileId, settings, updated_at: new Date().toISOString() }, { onConflict: 'song_id,profile_id' })
    : await db().from('song_gear').delete().eq('song_id', songId)
  if (error) throw error
}
