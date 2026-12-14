import { describe, expect, it } from 'vitest'
import { instrumentKind, noteFor, otherNotes, sameInstrument, tuningsFor } from './instrument'
import { setupChanges, type Song } from './song'

const song: Song = {
  id: '1', title: 'T', artist: 'A', key: '', bpm: 100, minutes: 4, status: 'ready', links: {}, keyChanges: [],
  tunings: [{ instrument: 'Guitarra', tuning: 'Drop D' }, { instrument: 'Bajo', tuning: 'E estándar' }],
  instrumentNotes: { Batería: 'entra con el hi-hat', Bajo: 'dedos, no púa' },
}

describe('instrumentos', () => {
  it('relaciona nombres parecidos y «Todos»', () => {
    expect(sameInstrument('Guitarra', 'guitarra eléctrica')).toBe(true)
    expect(sameInstrument('Bajo', 'Batería')).toBe(false)
    expect(sameInstrument('Todos', 'Voz')).toBe(true)
    expect(sameInstrument('', 'Voz')).toBe(false)
  })
  it('clasifica qué necesita ver cada instrumento', () => {
    expect(instrumentKind('Batería')).toBe('rhythm')
    expect(instrumentKind('Percusión')).toBe('rhythm')
    expect(instrumentKind('Voz')).toBe('voice')
    expect(instrumentKind('Guitarra')).toBe('melodic')
    expect(instrumentKind('Teclado / piano')).toBe('melodic')
  })
  it('afinación y nota de cada quien', () => {
    expect(tuningsFor(song, 'Guitarra').map((t) => t.tuning)).toEqual(['Drop D'])
    expect(tuningsFor(song, 'Batería')).toEqual([])
    expect(noteFor(song, 'Batería')).toBe('entra con el hi-hat')
    expect(noteFor(song, 'Voz')).toBe('')
  })
  it('las notas de los demás, sin la propia', () => {
    expect(otherNotes(song, 'Bajo')).toEqual([['Batería', 'entra con el hi-hat']])
    expect(otherNotes(song, null)).toHaveLength(2)
  })
})

describe('afinación por persona', () => {
  const song = { id: 's', title: 'x', artist: '', key: '', bpm: 100, minutes: 4, status: 'ready' as const, keyChanges: [], links: {},
    tunings: [{ instrument: 'Guitarra', tuning: 'Drop D' }, { instrument: 'Guitarra', tuning: 'C#', profileId: 'javi' }, { instrument: 'Bajo', tuning: 'E' }] }
  it('la afinación de una persona solo le sale a ella; las demás, a quien toca el instrumento', () => {
    expect(tuningsFor(song, 'Guitarra', 'javi').map((t) => t.tuning)).toEqual(['C#'])
    expect(tuningsFor(song, 'Guitarra', 'otro').map((t) => t.tuning)).toEqual(['Drop D'])
    expect(tuningsFor(song, 'Bajo', 'otro').map((t) => t.tuning)).toEqual(['E'])
  })
})

describe('lo propio manda al pasar de canción', () => {
  const base = { artist: '', key: '', bpm: 100, minutes: 4, status: 'ready' as const, keyChanges: [], links: {} }
  const actual = { ...base, id: 'a', title: 'a', tunings: [{ instrument: 'Todos', tuning: 'Drop D' }] }
  const sigue = { ...base, id: 'b', title: 'b', tunings: [{ instrument: 'Todos', tuning: 'E estándar' }, { instrument: 'Guitarra', tuning: 'Drop C' }] }
  const roles = ['Voz principal', 'Guitarra líder']
  it('con dos roles cuenta la afinación del instrumento aunque la voz vaya primero', () => {
    expect(tuningsFor(sigue, roles, 'javi').map((t) => t.tuning)).toEqual(['Drop C'])
    expect(setupChanges({ ...actual, tunings: tuningsFor(actual, roles, 'javi') }, { ...sigue, tunings: tuningsFor(sigue, roles, 'javi') }))
      .toEqual([{ kind: 'tuning', text: 'reafinar a Drop C' }])
  })
  it('lo puesto a su nombre aplica aunque el rol no coincida', () => {
    const conNombre = { ...sigue, tunings: [{ instrument: 'Todos', tuning: 'E estándar' }, { instrument: 'Guitarra', tuning: 'C#', profileId: 'javi' }] }
    expect(tuningsFor(conNombre, ['Voz principal'], 'javi').map((t) => t.tuning)).toEqual(['C#'])
  })
})
