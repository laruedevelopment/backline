import { describe, expect, it } from 'vitest'
import { gearPlan, packList, parseOptions, songNumbers, syncMyTuning, withGearChanges, withMyInstrument, type GearItem } from './myGear'
import type { Song } from './song'

const item = (p: Partial<GearItem> & { id: string; name: string }): GearItem => ({ kind: 'instrumento', instrument: 'Guitarra', tuning: '', options: [], defaultOption: '', isDefault: false, notes: '', ...p })
const strat = item({ id: 's', name: 'Strat', tuning: 'E estándar', isDefault: true })
const tele = item({ id: 't', name: 'Tele', tuning: 'Drop C' })
const comp = item({ id: 'c', name: 'Compresor', kind: 'pedal', instrument: '', options: ['Apagado', 'Humbucker', 'Single'], defaultOption: 'Humbucker' })
const song = (tuning: string, settings?: Record<string, string>) => ({ tuning, roles: ['Guitarra líder'], settings })

describe('mi equipo', () => {
  it('sugiere el instrumento que ya está en la afinación y no manda a reafinar', () => {
    const plan = gearPlan([strat, tele], [song('E estándar'), song('Drop C'), song('E estándar')])
    expect(plan.map((p) => p.instruments[0].name)).toEqual(['Strat', 'Tele', 'Strat'])
    expect(withGearChanges([{ kind: 'tuning', text: 'reafinar a Drop C' }], plan[1], 'Drop C')).toEqual([{ kind: 'gear', text: 'cambiar a Tele' }])
    expect(plan[2].retune).toBe(false) // la Strat quedó en estándar
  })
  it('si se fuerza el mismo instrumento, sí hay que reafinar y recuerda cómo quedó', () => {
    const plan = gearPlan([strat, tele], [song('E estándar'), song('Drop D', { s: '' }), song('Drop D', { s: '' })])
    expect(plan.map((p) => p.retune)).toEqual([false, true, false])
  })
  it('avisa solo cuando un pedal cambia de posición', () => {
    const plan = gearPlan([strat, comp], [song('E estándar'), song('E estándar', { c: 'Single' }), song('E estándar', { c: 'Single' }), song('E estándar')])
    expect(plan.map((p) => withGearChanges([], p, 'E estándar').map((c) => c.text))).toEqual([[], ['Compresor: Single'], [], ['Compresor: Humbucker']])
  })
  it('un pedal sin posiciones es apagado o encendido', () => {
    const delay = item({ id: 'd', name: 'Delay', kind: 'pedal', instrument: '' })
    const plan = gearPlan([delay], [song('E'), song('E', { d: 'Encendido' })])
    expect(withGearChanges([], plan[1], 'E').map((c) => c.text)).toEqual(['Delay: Encendido'])
  })
  it('sin instrumentos registrados no toca las órdenes de afinación', () => {
    const plan = gearPlan([comp], [song('E estándar'), song('Drop D')])
    expect(withGearChanges([{ kind: 'tuning', text: 'reafinar a Drop D' }], plan[1], 'Drop D')).toEqual([{ kind: 'tuning', text: 'reafinar a Drop D' }])
  })
  it('lee las posiciones escritas con comas', () => {
    expect(parseOptions(' Apagado, Humbucker,, Single , Single ')).toEqual(['Apagado', 'Humbucker', 'Single'])
  })
})

describe('la afinación que trae el instrumento', () => {
  const band = [{ instrument: 'Todos', tuning: 'E estándar', capo: 2 }]
  const song = { tunings: band } as Song
  const dropD = item({ id: 'd', name: 'Les Paul', tuning: 'Drop D' })
  it('al marcarlo queda mi afinación aparte, con el capo de la canción', () => {
    expect(syncMyTuning(band, undefined, dropD, 'javi')).toEqual([...band, { instrument: 'Guitarra', tuning: 'Drop D', capo: 2, profileId: 'javi' }])
  })
  it('al cambiar a uno que va como la banda, o al desmarcarlo, se quita', () => {
    const con = syncMyTuning(band, undefined, dropD, 'javi')
    expect(syncMyTuning(con, dropD, strat, 'javi')).toEqual(band)
    expect(syncMyTuning(con, dropD, undefined, 'javi')).toEqual(band)
  })
  it('en lo ya marcado también cuenta, salvo que la canción diga otra cosa a mi nombre', () => {
    expect(withMyInstrument(song, band, [dropD], { d: '' }, 'javi')[0].tuning).toBe('Drop D')
    const propia = { instrument: 'Guitarra', tuning: 'Drop C', profileId: 'javi' }
    expect(withMyInstrument({ tunings: [...band, propia] } as Song, [propia], [dropD], { d: '' }, 'javi')).toEqual([propia])
  })
  it('un instrumento sin afinación fija toma la de la canción', () => {
    const libre = item({ id: 'x', name: 'Ibanez' })
    expect(syncMyTuning(band, undefined, libre, 'javi')).toEqual(band)
    expect(withMyInstrument(song, band, [libre], { x: '' }, 'javi')).toEqual(band)
  })
})

describe('qué llevar al toque', () => {
  it('junta los instrumentos usados y solo los pedales marcados', () => {
    const list = packList([strat, tele, comp], [song('E estándar'), song('Drop C'), song('E estándar', { c: 'Single' }), song('E estándar')])
    expect(list.instruments.map((i) => [i.item.name, i.songs])).toEqual([['Strat', [1, 3, 4]], ['Tele', [2]]])
    expect(list.controls.map((c) => [c.item.name, c.songs, c.positions])).toEqual([['Compresor', [3], ['Single']]])
  })
  it('sin nada marcado no inventa pedales', () => {
    expect(packList([strat, comp], [song('E estándar')]).controls).toEqual([])
  })
  it('dice los números de canción como se leen', () => {
    expect(songNumbers([1])).toBe('1')
    expect(songNumbers([1, 3])).toBe('1 y 3')
    expect(songNumbers([1, 2, 3, 4])).toBe('1 a 4')
    expect(songNumbers([1, 3, 4])).toBe('1, 3 y 4')
  })
})
