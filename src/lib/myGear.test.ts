import { describe, expect, it } from 'vitest'
import { gearPlan, parseOptions, withGearChanges, type GearItem } from './myGear'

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
