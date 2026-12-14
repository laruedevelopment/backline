import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, ChevronRight, Plus } from 'lucide-react'
import Sheet from '../components/Sheet'
import ListSkeleton from '../components/Skeleton'
import { deleteGear, saveGear } from '../lib/api'
import { ask } from '../lib/confirm'
import { instrumentOptions } from '../lib/identity'
import { kindLabel, parseOptions, positionsOf, usualPosition, type GearItem, type GearKind } from '../lib/myGear'
import { useMyGear } from '../lib/useMyGear'

type Draft = Omit<GearItem, 'id' | 'options'> & { id?: string; options: string }
const blank = (p: Partial<Draft>): Draft => ({ kind: 'instrumento', name: '', instrument: 'Guitarra', tuning: '', options: '', defaultOption: '', isDefault: false, notes: '', ...p })

const PRESETS: [string, Partial<Draft>][] = [
  ['Guitarra', { instrument: 'Guitarra' }],
  ['Bajo', { instrument: 'Bajo' }],
  ['Compresor con selector', { kind: 'pedal', name: 'Compresor', options: 'Apagado, Humbucker, Single' }],
  ['Pedal de encender y apagar', { kind: 'pedal' }],
  ['Ampli con canales', { kind: 'amplificador', name: 'Ampli', options: 'Limpio, Crunch, Lead' }],
  ['Otra cosa', { kind: 'otro' }],
]

const subtitle = (g: GearItem) => (g.kind === 'instrumento'
  ? [g.instrument, g.tuning && `suele estar en ${g.tuning}`, g.isDefault && 'el de siempre'].filter(Boolean).join(' · ')
  : `${positionsOf(g).join(' · ')} — normalmente ${usualPosition(g)}`)

/** Lo que cada músico tiene: sirve para que el modo escenario le diga con qué tocar y qué mover entre canciones. */
export default function MyGearPage() {
  const { userId, items, loading, failed } = useMyGear()
  const qc = useQueryClient()
  const [draft, setDraft] = useState<Draft | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const patch = (p: Partial<Draft>) => setDraft((d) => (d ? { ...d, ...p } : d))
  const open = (d: Draft) => { setError(''); setDraft(d) }
  const refresh = () => qc.invalidateQueries({ queryKey: ['my-gear', userId] })
  const positions = draft ? positionsOf({ options: parseOptions(draft.options) } as GearItem) : []

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!draft || busy) return
    if (!draft.name.trim()) return setError('Ponle un nombre para reconocerlo en el escenario.')
    const playable = draft.kind === 'instrumento'
    setBusy(true); setError('')
    try {
      await saveGear({
        ...draft,
        instrument: playable ? draft.instrument : '',
        tuning: playable ? draft.tuning : '',
        options: playable ? [] : parseOptions(draft.options),
        defaultOption: playable ? '' : positions.includes(draft.defaultOption) ? draft.defaultOption : positions[0],
        isDefault: playable && draft.isDefault,
      })
      await refresh(); setDraft(null)
    } catch { setError('No pudimos guardarlo. Revisa tu conexión e intenta de nuevo.') }
    setBusy(false)
  }

  async function remove() {
    if (!draft?.id || !(await ask({ title: `¿Quitar «${draft.name}»?`, body: 'Deja de aparecer en tus canciones.', confirmLabel: 'Quitar' }))) return
    try { await deleteGear(draft.id); await refresh(); setDraft(null) } catch { setError('No pudimos quitarlo. Intenta de nuevo.') }
  }

  const groups: [string, GearItem[]][] = [['Instrumentos', items.filter((g) => g.kind === 'instrumento')], ['Pedales, amplis y lo demás', items.filter((g) => g.kind !== 'instrumento')]]

  return (
    <>
      <Link to="/perfil" className="btn ghost sm"><ArrowLeft size={16} aria-hidden /> Perfil</Link>
      <div className="page-head"><span className="eyebrow">Solo tú lo ves</span><h1 className="page-title">Mi equipo</h1></div>
      <p className="page-sub">Guarda con qué tocas. En cada canción marcas lo que cambia y el modo escenario te lo recuerda antes de la siguiente.</p>
      {loading && <ListSkeleton rows={3} />}
      {failed && <p className="form-error" role="alert">No pudimos cargar tu equipo. Revisa tu conexión e intenta de nuevo.</p>}
      {!userId && <p className="notice">Ingresa con tu cuenta para guardar tu equipo.</p>}
      {groups.map(([title, list]) => list.length > 0 && (
        <section key={title}>
          <h2 className="section-title">{title}</h2>
          <div className="list">
            {list.map((g) => (
              <button type="button" className="li" key={g.id} onClick={() => open({ ...g, options: g.options.join(', ') })}>
                <div className="li-main"><div className="li-title">{g.name}</div><div className="li-sub wrap">{subtitle(g)}</div></div>
                <ChevronRight size={20} color="var(--muted)" aria-hidden />
              </button>
            ))}
          </div>
        </section>
      ))}
      {userId && !loading && !failed && (
        <>
          <h2 className="section-title">{items.length ? 'Agregar' : 'Empieza por lo que más cambias'}</h2>
          <div className="filter-chips wrap">
            {PRESETS.map(([label, p]) => <button type="button" key={label} onClick={() => open(blank(p))}><Plus size={14} aria-hidden /> {label}</button>)}
          </div>
        </>
      )}

      {draft && (
        <Sheet title={draft.id ? 'Editar' : 'Agregar a mi equipo'} onClose={() => setDraft(null)} onSubmit={submit}>
          <label className="field">Qué es
            <select value={draft.kind} onChange={(e) => patch({ kind: e.target.value as GearKind })}>
              {Object.entries(kindLabel).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
          <label className="field">Nombre
            <input value={draft.name} maxLength={40} required placeholder={draft.kind === 'instrumento' ? 'Tele negra' : 'Compresor'} onChange={(e) => patch({ name: e.target.value })} />
          </label>
          {draft.kind === 'instrumento' ? (
            <>
              <label className="field">Instrumento
                <select value={draft.instrument} onChange={(e) => patch({ instrument: e.target.value })}>
                  {!instrumentOptions.includes(draft.instrument) && <option value={draft.instrument}>{draft.instrument || 'Elige…'}</option>}
                  {instrumentOptions.map((o) => <option key={o} value={o}>{o}</option>)}
                </select>
              </label>
              <label className="field">Afinación de este instrumento (opcional)
                <input value={draft.tuning} maxLength={30} placeholder="E estándar" onChange={(e) => patch({ tuning: e.target.value })} />
                <small className="li-sub wrap">Al marcarlo en una canción, esta queda como tu afinación. Déjalo vacío si lo afinas según cada canción.</small>
              </label>
              <label className="check-row"><input type="checkbox" checked={draft.isDefault} onChange={(e) => patch({ isDefault: e.target.checked })} /><span>Es el que uso normalmente</span></label>
            </>
          ) : (
            <>
              <label className="field">Posiciones, separadas por comas
                <input value={draft.options} maxLength={200} placeholder="Apagado, Encendido" onChange={(e) => patch({ options: e.target.value })} />
                <small className="li-sub wrap">Déjalo vacío si solo se prende y se apaga.</small>
              </label>
              <label className="field">Normalmente está en
                <select value={positions.includes(draft.defaultOption) ? draft.defaultOption : positions[0]} onChange={(e) => patch({ defaultOption: e.target.value })}>
                  {positions.map((o) => <option key={o} value={o}>{o}</option>)}
                </select>
              </label>
            </>
          )}
          <label className="field">Notas (opcional)
            <input value={draft.notes} maxLength={200} placeholder="Pastillas, calibre de cuerdas…" onChange={(e) => patch({ notes: e.target.value })} />
          </label>
          <div className="sheet-foot">
            {error && <p className="form-error" role="alert">{error}</p>}
            <div className="row">
              {draft.id && <button type="button" className="btn danger" disabled={busy} onClick={() => void remove()}>Quitar</button>}
              <button className="btn primary grow" disabled={busy}>{busy ? 'Guardando…' : 'Guardar'}</button>
            </div>
          </div>
        </Sheet>
      )}
    </>
  )
}
