// «Mi equipo»: lo que cada músico tiene y lo que usa en cada canción, y qué debe cambiar al pasar de una a otra.
import { sameInstrument } from './instrument'
import type { SetupChange } from './song'

export type GearKind = 'instrumento' | 'pedal' | 'amplificador' | 'otro'
export type GearItem = {
  id: string
  kind: GearKind
  name: string
  /** Solo instrumentos: cuál es («Guitarra», «Bajo»…). */
  instrument: string
  /** Solo instrumentos: la afinación en la que suele estar. */
  tuning: string
  /** Pedales, amplis y demás: sus posiciones. Vacío = apagado / encendido. */
  options: string[]
  defaultOption: string
  /** El instrumento que usa si la canción no dice otra cosa. */
  isDefault: boolean
  notes: string
}
/** Lo marcado en una canción: id de la cosa → posición (cadena vacía para un instrumento). */
export type SongGear = Record<string, string>

export const kindLabel: Record<GearKind, string> = { instrumento: 'Instrumento', pedal: 'Pedal', amplificador: 'Amplificador', otro: 'Otra cosa' }
const ON_OFF = ['Apagado', 'Encendido']

export const positionsOf = (item: GearItem) => (item.options.length ? item.options : ON_OFF)
export const usualPosition = (item: GearItem) => (positionsOf(item).includes(item.defaultOption) ? item.defaultOption : positionsOf(item)[0])

/** «Humbucker, Single» → ['Humbucker','Single'] (sin repetidas ni vacías, máximo 8). */
export const parseOptions = (text: string) => [...new Set(text.split(/[,\n/]+/).map((o) => o.trim().slice(0, 30)).filter(Boolean))].slice(0, 8)

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim()
/** «E», «estándar» y vacío son lo mismo. */
export const tuningKey = (s: string) => (!norm(s) || norm(s) === 'e' || /estandar/.test(norm(s)) ? 'e estandar' : norm(s))

/** Qué se lleva en una canción: `tuning` es la afinación que necesita quien toca y `roles` lo que toca en ella. */
export type PlanSong = { tuning: string; roles: string[]; settings?: SongGear }
export type PlanStep = {
  instruments: GearItem[]
  controls: { item: GearItem; value: string; changed: boolean }[]
  /** El instrumento cambió respecto a la canción anterior. */
  swapped: boolean
  /** Hay que reafinar el instrumento que se va a usar. */
  retune: boolean
}

function instrumentsFor(items: GearItem[], song: PlanSong): GearItem[] {
  const mine = items.filter((i) => i.kind === 'instrumento')
  const marked = mine.filter((i) => song.settings && i.id in song.settings)
  if (marked.length) return marked
  const fits = (i: GearItem) => !song.roles.length || !i.instrument || song.roles.some((r) => sameInstrument(i.instrument, r))
  const usual = mine.find((i) => i.isDefault && fits(i)) ?? mine.filter(fits)[0]
  if (!usual) return []
  // Si el de siempre no está en la afinación de la canción y otro del mismo tipo vive en ella, se sugiere ese.
  const need = tuningKey(song.tuning)
  if (tuningKey(usual.tuning) !== need) {
    const ready = mine.find((i) => fits(i) && i.id !== usual.id && i.tuning && tuningKey(i.tuning) === need && sameInstrument(i.instrument || usual.instrument, usual.instrument || i.instrument))
    if (ready) return [ready]
  }
  return [usual]
}

/** Recorre el setlist en orden: cada instrumento recuerda en qué afinación quedó la última vez que se usó. */
export function gearPlan(items: GearItem[], songs: PlanSong[]): PlanStep[] {
  const controls = items.filter((i) => i.kind !== 'instrumento')
  const tuned = new Map<string, string>(items.map((i) => [i.id, tuningKey(i.tuning)]))
  const position = new Map<string, string>()
  let previous: GearItem[] = []
  return songs.map((song, n) => {
    const instruments = instrumentsFor(items, song)
    const swapped = n > 0 && instruments.some((i) => !previous.some((p) => p.id === i.id))
    let retune = false
    if (instruments.length === 1) {
      const need = tuningKey(song.tuning)
      retune = n > 0 && tuned.get(instruments[0].id) !== need
      tuned.set(instruments[0].id, need)
    }
    previous = instruments
    return {
      instruments,
      swapped,
      retune,
      controls: controls.map((item) => {
        const marked = song.settings?.[item.id]
        const value = marked && positionsOf(item).includes(marked) ? marked : usualPosition(item)
        const before = position.get(item.id)
        position.set(item.id, value)
        return { item, value, changed: before !== undefined && before !== value }
      }),
    }
  })
}

/**
 * Las órdenes para pasar a la canción siguiente, juntando las de afinación, capo y pitch shifter con las del equipo.
 * `base`: lo que ya se calculó sin equipo. Si se cambia a un instrumento que ya está afinado, no se manda a reafinar.
 */
export function withGearChanges(base: SetupChange[], step: PlanStep | undefined, tuning: string): SetupChange[] {
  if (!step) return base
  let out = base
  if (step.instruments.length === 1) {
    out = base.filter((c) => c.kind !== 'tuning')
    if (step.retune) out = [base.find((c) => c.kind === 'tuning') ?? { kind: 'tuning', text: `afinar a ${tuning}` }, ...out]
  }
  return [
    ...(step.swapped ? [{ kind: 'gear' as const, text: `cambiar a ${step.instruments.map((i) => i.name).join(' y ')}` }] : []),
    ...out,
    ...step.controls.filter((c) => c.changed).map((c) => ({ kind: 'pedal' as const, text: `${c.item.name}: ${c.value}` })),
  ]
}
