import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { saveSongGear } from '../lib/api'
import { tuningsFor } from '../lib/instrument'
import { syncMyTuning, withMyInstrument, type SongGear } from '../lib/myGear'
import { keyChangeLabel, setupOf, tuningSummary, type Song } from '../lib/song'
import { useMyGear } from '../lib/useMyGear'
import { useActiveBand } from '../store/useBandSession'
import MemberNotes from './MemberNotes'
import Sheet from './Sheet'
import SongComments from './SongComments'
import SongMyGear from './SongMyGear'

/** Lo que ve un invitado al abrir una canción: los datos para leer y, de su parte, su propia nota y su equipo. No edita la canción. */
export default function GuestSongSheet({ song, onClose }: { song: Song; onClose: () => void }) {
  const band = useActiveBand()
  const gear = useMyGear()
  const qc = useQueryClient()
  const [draft, setDraft] = useState<SongGear>()
  const [tunings, setTunings] = useState(song.tunings)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const mine: SongGear = draft ?? gear.songs[song.id] ?? {}
  const roles = (song.lineup ?? []).filter((l) => l.profileId === gear.userId).map((l) => l.instrument)
  const playing = roles.length ? roles : gear.items.filter((g) => g.kind === 'instrumento' && g.id in mine).map((g) => g.instrument)
  const view = { ...song, tunings }
  const myTuning = setupOf({ ...view, tunings: withMyInstrument(view, tuningsFor(view, playing, gear.userId), gear.items, mine, gear.userId) }).tuning

  async function saveGear() {
    if (!draft || !gear.userId || busy) return
    setBusy(true); setError('')
    try {
      await saveSongGear(song.id, gear.userId, draft)
      qc.setQueryData(['song-gear', gear.userId], { ...gear.songs, [song.id]: draft })
      setDraft(undefined)
    } catch { setError('No pudimos guardar tu equipo. Revisa tu conexión e intenta de nuevo.') } finally { setBusy(false) }
  }

  return (
    <Sheet title={song.title} onClose={onClose}>
      <p className="li-sub wrap">{[song.artist, song.key && `Tono ${song.key}`, `${song.bpm} bpm`, `${song.minutes} min`].filter(Boolean).join(' · ')}</p>
      {song.tunings.length > 0 && <p className="li-sub wrap">Afinación: {tuningSummary(song)}</p>}
      {song.keyChanges.map((k, n) => <p key={n} className="li-sub wrap">Cambio de tono: {keyChangeLabel(k)}</p>)}
      {song.notes && <p className="opening-details">{song.notes}</p>}
      <p className="li-sub wrap">Eres invitado: aquí ves la canción y escribes tu propia nota. El repertorio lo edita la banda.</p>

      {band && <MemberNotes songId={song.id} bandId={band.id} canWrite canManage={false} />}
      {gear.userId && gear.items.length > 0 && (
        <>
          <SongMyGear items={gear.items} settings={mine} tuning={myTuning} onChange={(next, before, after) => {
            setDraft(next)
            if (before || after) setTunings((t) => syncMyTuning(t, before, after, gear.userId!))
          }} />
          {draft && <button type="button" className="btn primary" disabled={busy} onClick={() => void saveGear()}>{busy ? 'Guardando…' : 'Guardar mi equipo'}</button>}
          {error && <p className="form-error" role="alert">{error}</p>}
        </>
      )}
      {band && <SongComments songId={song.id} bandId={band.id} canWrite={false} canModerate={false} />}
    </Sheet>
  )
}
