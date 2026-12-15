// «Mi equipo»: lo que cada músico tiene y lo que usa en cada canción, y qué debe cambiar al pasar de una a otra.
import { sameInstrument, tuningsFor } from './instrument'
import type { SetupChange, Song, Tuning } from './song'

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

/** El instrumento marcado en la canción que trae su propia afinación (con dos o más no hay una sola que poner). */
function tunedInstrument(items: GearItem[], settings: SongGear | undefined) {
  const marked = items.filter((i) => i.kind === 'instrumento' && i.tuning.trim() && settings && i.id in settings)
  return marked.length === 1 ? marked[0] : undefined
}

/** Mi afinación con ese instrumento: la suya, con el capo y el pitch shifter que pida la canción. */
function ownTuning(band: Tuning[], item: GearItem, profileId: string): Tuning {
  const capo = band.find((t) => t.capo)?.capo, shift = band.find((t) => t.shift)?.shift
  return { instrument: item.instrument, tuning: item.tuning.trim(), ...(capo ? { capo } : {}), ...(shift ? { shift } : {}), profileId }
}

/**
 * Lo que me toca en una canción contando la guitarra (o el bajo…) que marqué: si vive en una afinación, esa es la mía.
 * Lo escrito a mi nombre en la canción manda sobre esto.
 */
export function withMyInstrument(song: Song, mine: Tuning[], items: GearItem[], settings: SongGear | undefined, profileId: string | undefined): Tuning[] {
  const item = tunedInstrument(items, settings)
  if (!item || !profileId || song.tunings.some((t) => t.profileId === profileId)) return mine
  return [ownTuning(mine, item, profileId)]
}

/**
 * Al cambiar de instrumento en el editor: se quita la afinación a mi nombre que venía del anterior y, si el nuevo vive en una
 * distinta de la de la banda, se agrega la suya.
 */
export function syncMyTuning(tunings: Tuning[], before: GearItem | undefined, after: GearItem | undefined, profileId: string): Tuning[] {
  const replaced = (t: Tuning) => t.profileId === profileId && (
    (!!before && sameInstrument(t.instrument, before.instrument) && tuningKey(t.tuning) === tuningKey(before.tuning))
    || (!!after?.tuning.trim() && sameInstrument(t.instrument, after.instrument)))
  const rest = tunings.filter((t) => !replaced(t))
  if (!after?.tuning.trim() || rest.some((t) => t.profileId === profileId && sameInstrument(t.instrument, after.instrument))) return rest
  const band = tuningsFor({ tunings: rest.filter((t) => !t.profileId) } as Song, after.instrument)
  const same = band.length ? band.every((t) => tuningKey(t.tuning) === tuningKey(after.tuning)) : tuningKey(after.tuning) === tuningKey('')
  return same ? rest : [...rest, ownTuning(band, after, profileId)]
}

export type PackItem = { item: GearItem; songs: number[]; marked: boolean; positions: string[] }
export type PackList = { instruments: PackItem[]; controls: PackItem[] }

/**
 * Lo que hay que llevar a un toque: los instrumentos que se usan en el setlist (los marcados en cada canción o, si no hay marca, el que se sugiere)
 * y los pedales o amplificadores marcados en alguna canción, con en qué números de canción se usan y en qué posiciones.
 */
export function packList(items: GearItem[], songs: PlanSong[]): PackList {
  const steps = gearPlan(items, songs)
  const inst = new Map<string, PackItem>()
  const ctrl = new Map<string, PackItem>()
  steps.forEach((step, n) => {
    step.instruments.forEach((i) => {
      const e = inst.get(i.id) ?? { item: i, songs: [], marked: false, positions: [] }
      e.songs.push(n + 1)
      if (songs[n].settings && i.id in songs[n].settings!) e.marked = true
      inst.set(i.id, e)
    })
    step.controls.forEach((c) => {
      const marked = !!songs[n].settings && c.item.id in songs[n].settings!
      if (!marked && !ctrl.has(c.item.id)) return
      const e = ctrl.get(c.item.id) ?? { item: c.item, songs: [], marked: true, positions: [] }
      if (marked) e.songs.push(n + 1)
      if (marked && !e.positions.includes(c.value)) e.positions.push(c.value)
      ctrl.set(c.item.id, e)
    })
  })
  return { instruments: [...inst.values()], controls: [...ctrl.values()].filter((c) => c.songs.length > 0) }
}

/** «1, 2 y 5» / «1 a 4». */
export function songNumbers(nums: number[]): string {
  if (nums.length === 0) return ''
  if (nums.length > 2 && nums.every((n, k) => k === 0 || n === nums[k - 1] + 1)) return `${nums[0]} a ${nums[nums.length - 1]}`
  if (nums.length === 1) return String(nums[0])
  return `${nums.slice(0, -1).join(', ')} y ${nums[nums.length - 1]}`
}
