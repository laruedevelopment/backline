import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { saveSongGear } from '../lib/api'
import { positionsOf, usualPosition, type SongGear } from '../lib/myGear'
import { useMyGear } from '../lib/useMyGear'

/** Con qué toco yo esta canción. Se guarda al tocar, sin esperar el «Guardar» de la canción (es privado y no la cambia). */
export default function SongMyGear({ songId }: { songId: string }) {
  const { userId, items, songs } = useMyGear()
  const qc = useQueryClient()
  const [msg, setMsg] = useState('')
  if (!userId) return null
  const settings: SongGear = songs[songId] ?? {}
  const instruments = items.filter((g) => g.kind === 'instrumento')
  const controls = items.filter((g) => g.kind !== 'instrumento')

  async function change(id: string, value: string | undefined) {
    const next = { ...settings }
    if (value === undefined) delete next[id]; else next[id] = value
    const key = ['song-gear', userId]
    const before = qc.getQueryData<Record<string, SongGear>>(key)
    qc.setQueryData(key, { ...songs, [songId]: next })
    setMsg('')
    try { await saveSongGear(songId, userId!, next); setMsg('Guardado') } catch { qc.setQueryData(key, before); setMsg('No pudimos guardarlo. Intenta de nuevo.') }
  }

  return (
    <details className="fold">
      <summary>Mi equipo en esta canción{Object.keys(settings).length ? <small>{Object.keys(settings).length}</small> : null}</summary>
      <div className="fold-body">
        {!items.length && <p className="li-sub wrap">Todavía no tienes nada guardado. <Link to="/perfil/equipo" style={{ color: 'var(--amber)', fontWeight: 600 }}>Agregar mi equipo</Link></p>}
        {instruments.length > 0 && (
          <>
            <h4 className="fold-sub">Con qué la toco</h4>
            <div className="filter-chips wrap" role="group" aria-label="Con qué la toco">
              {instruments.map((g) => <button type="button" key={g.id} className={g.id in settings ? 'active' : ''} aria-pressed={g.id in settings} onClick={() => void change(g.id, g.id in settings ? undefined : '')}>{g.name}</button>)}
            </div>
            <p className="li-sub wrap">Si no marcas ninguno, va el de siempre (o el que ya esté en la afinación).</p>
          </>
        )}
        {controls.map((g) => (
          <label className="gear-row" key={g.id}>
            <span>{g.name}</span>
            <select value={settings[g.id] ?? ''} onChange={(e) => void change(g.id, e.target.value || undefined)}>
              <option value="">Lo normal ({usualPosition(g)})</option>
              {positionsOf(g).map((o) => <option key={o} value={o}>{o}</option>)}
            </select>
          </label>
        ))}
        {msg && <p className="li-sub" role="status">{msg}</p>}
      </div>
    </details>
  )
}
