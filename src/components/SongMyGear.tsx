import { Link } from 'react-router-dom'
import { positionsOf, usualPosition, type GearItem, type SongGear } from '../lib/myGear'

type Props = { items: GearItem[]; settings: SongGear; onChange: (next: SongGear, before?: GearItem, after?: GearItem) => void; tuning: string }

/** Con qué toco yo esta canción. Se guarda con el botón «Guardar» de la canción. */
export default function SongMyGear({ items, settings, onChange, tuning }: Props) {
  const instruments = items.filter((g) => g.kind === 'instrumento')
  const controls = items.filter((g) => g.kind !== 'instrumento')

  // Un solo instrumento de cada tipo: marcar otra guitarra suelta la anterior.
  function pick(g: GearItem) {
    const next = { ...settings }
    if (g.id in next) { delete next[g.id]; onChange(next, g); return }
    const before = instruments.find((x) => x.id in next && x.instrument === g.instrument)
    if (before) delete next[before.id]
    next[g.id] = ''
    onChange(next, before, g)
  }
  function position(id: string, value: string) {
    const next = { ...settings }
    if (value) next[id] = value; else delete next[id]
    onChange(next)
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
              {instruments.map((g) => <button type="button" key={g.id} className={g.id in settings ? 'active' : ''} aria-pressed={g.id in settings} onClick={() => pick(g)}>{g.name}{g.tuning ? ` · ${g.tuning}` : ''}</button>)}
            </div>
            <p className="li-sub wrap">Si no marcas ninguno, va el de siempre (o el que ya esté en la afinación).</p>
            <p className="notice" role="status">Tu afinación en esta canción: <b>{tuning}</b></p>
          </>
        )}
        {controls.map((g) => (
          <label className="gear-row" key={g.id}>
            <span>{g.name}</span>
            <select value={settings[g.id] ?? ''} onChange={(e) => position(g.id, e.target.value)}>
              <option value="">Lo normal ({usualPosition(g)})</option>
              {positionsOf(g).map((o) => <option key={o} value={o}>{o}</option>)}
            </select>
          </label>
        ))}
      </div>
    </details>
  )
}
