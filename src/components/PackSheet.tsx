import { useState } from 'react'
import { Link } from 'react-router-dom'
import { tuningsFor } from '../lib/instrument'
import { gearPlan, packList, songNumbers, withGearChanges, type GearItem } from '../lib/myGear'
import { setupChanges, setupOf } from '../lib/song'
import type { StageSong } from '../lib/setlistItems'
import { useMyGear } from '../lib/useMyGear'
import { withMyInstrument } from '../lib/myGear'
import Sheet from './Sheet'

/** «Qué llevar»: de mi equipo, lo que uso en este setlist (instrumentos con su afinación y pedales o amplificadores marcados). */
export default function PackSheet({ songs, instrument, name, onClose }: { songs: StageSong[]; instrument: string | null; name: string; onClose: () => void }) {
  const gear = useMyGear()
  const [copied, setCopied] = useState(false)
  const mine = songs.map((s) => {
    const roles = s.myRoles?.length ? s.myRoles : [instrument].filter((x): x is string => !!x)
    const view = { ...s, tunings: withMyInstrument(s, tuningsFor(s, roles, gear.userId), gear.items, gear.songs[s.id], gear.userId) }
    return { view, plan: { tuning: setupOf(view).tuning, roles, settings: gear.songs[s.id] } }
  })
  const plan = mine.map((m) => m.plan)
  const pack = packList(gear.items, plan)
  // Lo que hay que hacer al pasar de una canción a la siguiente (afinar, capo, pitch shifter, cambiar de instrumento, pedales).
  const steps = gearPlan(gear.items, plan)
  const changes = mine.slice(1).map((m, k) => ({ n: k + 2, title: songs[k + 1].title, list: withGearChanges(setupChanges(mine[k].view, m.view), steps[k + 1], m.plan.tuning) })).filter((c) => c.list.length > 0)
  const tuningOf = (i: GearItem) => (i.tuning ? `afinada en ${i.tuning}` : 'se afina según cada canción')
  const text = [
    `Qué llevar · ${name}`,
    ...pack.instruments.map((p) => `• ${p.item.name} (${p.item.instrument || 'instrumento'}) — canciones ${songNumbers(p.songs)}`),
    ...pack.controls.map((p) => `• ${p.item.name} — canciones ${songNumbers(p.songs)}: ${p.positions.join(', ')}`),
    ...(changes.length ? ['', 'Cambios durante el toque', ...changes.map((c) => `${c.n}. ${c.title}: ${c.list.map((x) => x.text).join(' · ')}`)] : []),
  ].join('\n')
  const empty = pack.instruments.length === 0 && pack.controls.length === 0 && changes.length === 0

  return (
    <Sheet title="Qué llevar al toque" onClose={onClose}>
      <p className="li-sub wrap">Sale de «Mi equipo» y de lo que marcaste en cada canción de {name}.</p>
      {gear.items.length === 0 && <p className="empty">Todavía no tienes equipo guardado. <Link to="/perfil/equipo" onClick={onClose} style={{ color: 'var(--amber)', fontWeight: 600 }}>Agrégalo en Mi equipo</Link> y aquí saldrá lo que necesitas.</p>}
      {gear.items.length > 0 && empty && <p className="empty">Ninguna canción de este setlist tiene instrumento marcado. Abre una canción y elige «Mi equipo en esta canción».</p>}
      {pack.instruments.length > 0 && (
        <>
          <div className="section-title" style={{ marginTop: 6 }}>Instrumentos</div>
          <div className="list">
            {pack.instruments.map((p) => (
              <div key={p.item.id} className="li">
                <div className="li-main">
                  <div className="li-title">{p.item.name}</div>
                  <div className="li-sub">{p.item.instrument || 'Instrumento'} · {tuningOf(p.item)} · canciones {songNumbers(p.songs)}{p.marked ? '' : ' (sugerido)'}</div>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
      {pack.controls.length > 0 && (
        <>
          <div className="section-title" style={{ marginTop: 6 }}>Pedales y amplificadores</div>
          <div className="list">
            {pack.controls.map((p) => (
              <div key={p.item.id} className="li">
                <div className="li-main">
                  <div className="li-title">{p.item.name}</div>
                  <div className="li-sub">Canciones {songNumbers(p.songs)} · {p.positions.join(', ')}</div>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
      {changes.length > 0 && (
        <>
          <div className="section-title" style={{ marginTop: 6 }}>Cambios durante el toque</div>
          <div className="list">
            {changes.map((c) => (
              <div key={c.n} className="li">
                <div className="li-main">
                  <div className="li-title">{c.n}. {c.title}</div>
                  <div className="li-sub wrap">{c.list.map((x) => x.text).join(' · ')}</div>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
      {!empty && (
        <button type="button" className="btn" onClick={() => { navigator.clipboard.writeText(text).then(() => { setCopied(true); window.setTimeout(() => setCopied(false), 2000) }).catch(() => {}) }}>{copied ? 'Copiado ✓' : 'Copiar la lista'}</button>
      )}
    </Sheet>
  )
}
