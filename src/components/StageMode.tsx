import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Columns2, Minus, Pause, Play, Plus, RotateCw, Scan, SlidersHorizontal, Sun, Timer, X } from 'lucide-react'
import { startClick, stopClick, useClickFor } from '../lib/clickEngine'
import { countLabel, meterSpec } from '../lib/meter'
import { readStageClick, saveStageClick, type StageClickSettings } from '../lib/stageClick'
import { useKeepAwake } from '../lib/keepAwake'
import { useAuth } from '../store/useAuth'
import { parseChart, transposeChordLine, wrapAligned, transposeLabel, type ChartLine } from '../lib/chart'
import { instrumentOptions } from '../lib/identity'
import { instrumentKind, noteFor, otherNotes, tuningsFor } from '../lib/instrument'
import { gearPlan, usualPosition, withGearChanges, withMyInstrument } from '../lib/myGear'
import { useMyGear } from '../lib/useMyGear'
import { pageKey } from '../lib/pageKey'
import type { StageSong } from '../lib/setlistItems'
import { keyChangeLabel, setupChanges, setupOf, usefulNote, type Song } from '../lib/song'

const SIZE_KEY = 'backline-stage-size-v2'
const INSTR_KEY = 'backline-stage-instrument'
const MIN_SIZE = 16, MAX_SIZE = 72, DEFAULT_SIZE = 32
const MIN_FIT = 20 // «Ajustar» no baja de aquí: si no cabe, la letra queda en páginas legibles en vez de diminuta
const readSize = () => { try { const n = Number(localStorage.getItem(SIZE_KEY)); return n >= MIN_SIZE && n <= MAX_SIZE ? n : DEFAULT_SIZE } catch { return DEFAULT_SIZE } }
const readInstrument = () => { try { return localStorage.getItem(INSTR_KEY) } catch { return null } }
const COLS_KEY = 'backline-stage-cols'
const FIT_KEY = 'backline-stage-fit'
const HOLD_MS = 600 // Enter sostenido en el pedal = canción anterior
const COLUMN_GAP = 48 // px; igual que en el CSS de .chart.cols2
const readCols = (): 1 | 2 => { try { return localStorage.getItem(COLS_KEY) === '2' ? 2 : 1 } catch { return 1 } }
const readFit = () => { try { return localStorage.getItem(FIT_KEY) === '1' } catch { return false } }
const remember = (k: string, v: string) => { try { localStorage.setItem(k, v) } catch { /* solo en memoria */ } }

/** Letra y acordes en bloques centrados: cada línea de acordes va pegada a su letra (se alinean por columna). */
type Block = { kind: 'pair'; lines: { text: string; chords: boolean }[] } | { kind: 'section'; text: string } | { kind: 'line'; text: string } | { kind: 'cue'; text: string } | { kind: 'gap' }
function toBlocks(chart: ChartLine[], shiftLine: (s: string) => string, mono: boolean, maxCols: number): Block[] {
  const raw: Block[] = []
  const push = (b: Block) => {
    if (b.kind !== 'pair') { raw.push(b); return }
    for (const part of wrapAligned(b.lines.map((l) => l.text), maxCols)) raw.push({ kind: 'pair', lines: part.map((text, n) => ({ text, chords: b.lines[n].chords })) })
  }
  for (let k = 0; k < chart.length; k++) {
    const l = chart[k]
    if (l.kind === 'blank') push({ kind: 'gap' })
    else if (l.kind === 'section') push({ kind: 'section', text: l.text })
    else if (l.kind === 'cue') push({ kind: 'cue', text: l.text })
    else if (l.kind === 'chords') {
      const nextLine = chart[k + 1]
      if (nextLine?.kind === 'lyric') { push({ kind: 'pair', lines: [{ text: shiftLine(l.text), chords: true }, { text: nextLine.text, chords: false }] }); k++ } else push({ kind: 'pair', lines: [{ text: shiftLine(l.text), chords: true }] })
    } else push(mono ? { kind: 'pair', lines: [{ text: l.text, chords: false }] } : { kind: 'line', text: l.text })
  }
  // Una sección sin letra debajo (por ejemplo «Intro» para la voz) se omite.
  return raw.filter((b, k) => b.kind !== 'section' || raw.slice(k + 1).find((x) => x.kind !== 'gap')?.kind === 'pair' || raw.slice(k + 1).find((x) => x.kind !== 'gap')?.kind === 'line')
}

/** Pantalla limpia para el toque: canción actual en grande, tono, afinación y la siguiente. */
/** `instrument`: lo que toca quien lo abre. Con eso ve primero lo suyo: su afinación, su nota y, según el instrumento, la letra o los acordes. */
export default function StageMode({ songs, instrument, onClose }: { songs: StageSong[]; instrument?: string | null; onClose: () => void }) {
  // La posición se guarda: si el celular recarga la página o el sistema la cierra en pleno toque, se vuelve a la misma canción.
  const posKey = `backline-stage-pos:${songs[0]?.id ?? ''}:${songs.length}`
  const [i, setI] = useState(() => { try { const n = Number(sessionStorage.getItem(posKey)); return Number.isInteger(n) && n >= 0 && n < songs.length ? n : 0 } catch { return 0 } })
  useEffect(() => { try { sessionStorage.setItem(posKey, String(i)) } catch { /* solo en memoria */ } }, [i, posKey])
  // El botón «Atrás» del celular cierra el escenario (no la página); al salir se limpia la entrada extra del historial.
  useEffect(() => {
    history.pushState({ ...history.state, stage: true }, '')
    const onPop = () => onClose()
    window.addEventListener('popstate', onPop)
    return () => { window.removeEventListener('popstate', onPop); if (history.state?.stage) history.back() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const me = useAuth((a) => a.session?.user.id)
  const [picked, setPicked] = useState<string | null>(readInstrument)
  const [picking, setPicking] = useState(false)
  // Lo que toca esta persona en cada canción: lo que acaba de elegir aquí; si no, sus roles en «Quién toca»; si no, el de su perfil.
  const [chosen, setChosen] = useState<string | null>(null)
  const rolesOf = (s?: StageSong) => (chosen ? [chosen] : s?.myRoles?.length ? s.myRoles : [instrument || picked || ''].filter(Boolean))
  const roles = rolesOf(songs[i])
  // Quien canta y toca ve lo de su instrumento (acordes incluidos), no la vista de solo voz.
  const who = roles.find((r) => instrumentKind(r) !== 'voice') ?? roles[0] ?? null
  const [mine, setMine] = useState(true)
  const [vw, setVw] = useState(() => window.innerWidth)
  useEffect(() => {
    const on = () => setVw(window.innerWidth)
    window.addEventListener('resize', on)
    return () => window.removeEventListener('resize', on)
  }, [])
  // El tono se recuerda por canción: si vuelves atrás sin querer no pierdes el ajuste.
  const [shifts, setShifts] = useState<Record<string, number>>({})
  const [size, setSize] = useState(readSize)
  const [cols, setCols] = useState<1 | 2>(readCols)
  const [fit, setFit] = useState(readFit)
  const [autoId, setAutoId] = useState<string | null>(null) // canción que se desplaza sola (se detiene al cambiar de canción)
  const [speed, setSpeed] = useState(1)
  const [awakeNote, setAwakeNote] = useState(true)
  const chartRef = useRef<HTMLDivElement>(null)
  const awake = useKeepAwake(true)
  const [forced, setForced] = useState(false) // giro por CSS cuando el navegador no deja bloquear la orientación
  const [locked, setLocked] = useState(false)
  const cur = songs[Math.min(i, songs.length - 1)]
  const shift = shifts[cur.id] ?? 0
  const setShift = (f: number | ((v: number) => number)) => setShifts((m) => ({ ...m, [cur.id]: typeof f === 'function' ? f(m[cur.id] ?? 0) : f }))
  const next = songs[i + 1]
  // Deslizar a los lados cambia de canción (en el celular no hay teclado). Se ignora si el dedo empezó sobre la letra y fue un desplazamiento vertical.
  const [touch, setTouch] = useState<{ x: number; y: number } | null>(null)
  const onSwipeEnd = (e: React.TouchEvent) => {
    const t = e.changedTouches[0]
    // En dos páginas el deslizamiento horizontal mueve la página (no la canción): cambiar de canción sin querer en tarima es peor que no poder deslizar.
    if (touch && t && columns !== 2) {
      const dx = t.clientX - touch.x, dy = t.clientY - touch.y
      if (Math.abs(dx) > 80 && Math.abs(dy) < 50) { if (dx < 0 && i < songs.length - 1) go(i + 1); else if (dx > 0 && i > 0) go(i - 1) }
    }
    setTouch(null)
  }
  const view = mine && who ? who : null
  const kind = view ? instrumentKind(view) : 'melodic'
  // La batería no lee acordes ni letra; la voz lee la letra sin acordes.
  const chart = useMemo(() => {
    const all = cur.lyrics ? parseChart(cur.lyrics) : []
    return kind === 'rhythm' ? [] : kind === 'voice' ? all.filter((l) => l.kind !== 'chords') : all
  }, [cur.lyrics, kind])
  // Cada canción se mira con lo que se toca en ESA canción, no en la que está sonando.
  const gear = useMyGear()
  const forMe = (s: StageSong): Song => ({ ...s, tunings: withMyInstrument(s, rolesOf(s).length || s.tunings.some((t) => t.profileId === me) ? tuningsFor(s, rolesOf(s), me) : s.tunings, gear.items, gear.songs[s.id], me) })
  const forView = (s: StageSong): Song => (view ? forMe(s) : s)
  const myNote = view ? noteFor(cur, view) : ''
  // Con «Mi equipo»: qué instrumento toma en cada canción, en qué quedó afinado y cómo van sus pedales.
  const plan = gear.items.length ? gearPlan(gear.items, songs.map((s) => ({ tuning: setupOf(forMe(s)).tuning, roles: rolesOf(s), settings: gear.songs[s.id] }))) : []
  const step = plan[Math.min(i, songs.length - 1)]
  // Afinación, capo y pitch shifter de quien está mirando. «Cambia» = distinto a la canción anterior.
  const setup = setupOf(forView(cur))
  const before = i > 0 ? setupOf(forView(songs[i - 1])) : null
  // Si cambia a un instrumento que ya está afinado, la afinación no se marca como algo por hacer.
  const tuningChanged = step && step.instruments.length === 1 ? step.retune : !!before && before.tuning.toLowerCase() !== setup.tuning.toLowerCase()
  const baseRows = [
    { kind: 'tuning', name: 'Afinación', value: setup.tuning, changed: tuningChanged },
    { kind: 'capo', name: 'Capo', value: setup.capo || 'Quitar', changed: !!before && before.capo !== setup.capo },
    { kind: 'shift', name: 'Pitch shifter', value: setup.shift || 'Apagar', changed: !!before && before.shift !== setup.shift },
  ].filter((r, k) => k === 0 || r.changed || (k === 1 ? setup.capo : setup.shift))
  const setupRows = [
    ...(step?.instruments.length ? [{ kind: 'gear', name: 'Con', value: step.instruments.map((x) => x.name).join(' · '), changed: step.swapped }] : []),
    ...baseRows,
    // Los pedales solo salen si cambian o no van en su posición de siempre.
    ...(step?.controls ?? []).filter((c) => c.changed || c.value !== usualPosition(c.item)).map((c) => ({ kind: 'pedal', name: c.item.name, value: c.value, changed: c.changed })),
  ]
  // En «mi vista» solo lo mío; las notas de los demás instrumentos se ven en «Todo».
  const others = view ? [] : otherNotes(cur, null)
  const hasChords = chart.some((l) => l.kind === 'chords')
  // Girar la pantalla solo tiene sentido en celulares y tabletas (táctiles o de pantalla angosta), no en un computador.
  const canRotate = forced || locked || window.matchMedia('(pointer: coarse)').matches || vw < 900
  const columns: 1 | 2 = cols === 2 && vw >= 700 ? 2 : 1
  const playing = autoId === cur.id
  // Con la letra ajustada o en dos páginas no hay desplazamiento: se muestra solo una línea con lo esencial y la letra ocupa todo.
  // En el modo normal la información va dentro del mismo desplazamiento que la letra: sale sola al bajar, sin saltos ni líneas cortadas.
  const compact = chart.length > 0 && (fit || columns === 2)
  const infoRef = useRef<HTMLDivElement>(null)
  // Estructura de la canción (para quien no lee la letra, como la batería).
  const sections = useMemo(() => (cur.lyrics ? parseChart(cur.lyrics).filter((l) => l.kind === 'section').map((l) => l.text) : []), [cur.lyrics])
  // Con acordes la letra va en monoespaciada (para alinear) y se reduce lo justo para que cada línea quepa sin desplazarse de lado.
  const stageW = ((forced ? window.innerHeight : vw) - 40 - (columns === 2 ? COLUMN_GAP : 0)) / columns
  // Las líneas largas se parten (acorde y letra juntos) al ancho de la columna con el tamaño de letra elegido: así Aa siempre funciona.
  const maxCols = Math.max(12, Math.floor(stageW / ((fit ? MIN_FIT : size) * 0.62)))
  const blocks = useMemo(() => toBlocks(chart, (t) => transposeChordLine(t, shift), hasChords, maxCols), [chart, shift, hasChords, maxCols])
  const longest = Math.max(1, ...blocks.flatMap((b) => (b.kind === 'pair' ? b.lines.map((l) => l.text.length) : [])))
  const chartSize = size
  const toggleCols = () => setCols((c) => { const n = c === 2 ? 1 : 2; remember(COLS_KEY, String(n)); return n })
  const toggleFit = () => setFit((f) => { remember(FIT_KEY, f ? '0' : '1'); return !f })
  const togglePlay = () => setAutoId((a) => (a === cur.id ? null : cur.id))

  // «Ajustar»: el mayor tamaño de letra con el que toda la canción cabe en pantalla sin desplazarse (en una o en dos páginas).
  useLayoutEffect(() => {
    const el = chartRef.current
    if (!el || !fit) return
    // Una línea más ancha que su columna se monta sobre la otra columna: eso nunca es aceptable.
    const linesOk = () => columns !== 2 || ![...el.querySelectorAll<HTMLElement>('.chart-pair, .chart-lyric')].some((n) => n.scrollWidth > n.clientWidth + 1)
    const fits = (n: number) => {
      el.style.fontSize = `${n}px`
      return linesOk() && (columns === 2 ? el.scrollWidth <= el.clientWidth + 2 : el.scrollHeight <= el.clientHeight + 2)
    }
    const top = hasChords ? Math.min(MAX_SIZE, Math.floor(stageW / (longest * 0.62))) : MAX_SIZE
    const search = (from: number, ok: (n: number) => boolean) => {
      let lo = from, hi = top, best = 0
      while (lo <= hi) {
        const mid = (lo + hi) >> 1
        if (ok(mid)) { best = mid; lo = mid + 1 } else hi = mid - 1
      }
      return best
    }
    // Lo más grande que cabe en una página sin bajar de MIN_FIT; si no cabe, lo más grande en el que ninguna línea se sale de su columna.
    let best = search(MIN_FIT, fits)
    if (!best) {
      // No cabe en una página: queda en páginas legibles (MIN_FIT), o menos solo si a ese tamaño una línea se saldría de la columna.
      el.style.fontSize = `${Math.min(MIN_FIT, top)}px`
      best = linesOk() ? Math.min(MIN_FIT, top) : search(10, (n) => { el.style.fontSize = `${n}px`; return linesOk() })
    }
    el.style.fontSize = `${Math.max(10, best)}px`
  }, [fit, columns, cur.id, blocks, vw, compact, stageW, longest, hasChords])

  // Páginas (en dos columnas): cuántas hay y en cuál estás, para saber siempre si falta letra por ver.
  const [pageInfo, setPageInfo] = useState({ page: 1, pages: 1 })
  const measurePages = () => {
    const el = chartRef.current
    if (!el || columns !== 2) { setPageInfo((v) => (v.pages === 1 && v.page === 1 ? v : { page: 1, pages: 1 })); return }
    const step = el.clientWidth + COLUMN_GAP
    const pages = Math.max(1, Math.ceil((el.scrollWidth + COLUMN_GAP - 4) / step))
    const page = Math.min(pages, Math.round(el.scrollLeft / step) + 1)
    setPageInfo((v) => (v.pages === pages && v.page === page ? v : { page, pages }))
  }
  useEffect(() => {
    const id = requestAnimationFrame(measurePages)
    return () => cancelAnimationFrame(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [columns, blocks, vw, fit, size, compact, cur.id, shift])

  // La rueda del ratón (vertical) pasa de página cuando la letra está en dos páginas.
  useEffect(() => {
    const el = chartRef.current
    if (!el || columns !== 2) return
    let last = 0
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const d = e.deltaY || e.deltaX
      const now = performance.now()
      if (Math.abs(d) < 4 || now - last < 450) return // un giro de rueda = una página
      last = now
      el.scrollBy({ left: Math.sign(d) * (el.clientWidth + COLUMN_GAP), behavior: 'smooth' })
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [columns, cur.id, compact, chart.length])

  // Desplazamiento automático: recorre la letra durante lo que dura la canción (con la velocidad elegida). En dos páginas cambia de página a ese ritmo.
  useEffect(() => {
    const el = chartRef.current
    if (!playing || !el) return
    const seconds = Math.max(40, (cur.minutes || 4) * 60) * 0.92
    if (columns === 2) {
      const page = el.clientWidth + COLUMN_GAP
      const pages = Math.max(1, Math.ceil((el.scrollWidth + COLUMN_GAP) / page))
      if (pages <= 1) return
      const timer = window.setInterval(() => {
        if (el.scrollLeft + el.clientWidth >= el.scrollWidth - 4) { setAutoId(null); return }
        el.scrollBy({ left: page, behavior: 'smooth' })
      }, (seconds / pages / speed) * 1000)
      return () => window.clearInterval(timer)
    }
    let raf = 0
    let last = performance.now()
    const start = infoRef.current?.offsetHeight ?? 0 // la letra empieza debajo de la información de la canción
    let pos = Math.max(el.scrollTop, start)
    el.scrollTop = pos
    const tick = (now: number) => {
      const total = el.scrollHeight - el.clientHeight
      if (total <= 0) return
      if (Math.abs(el.scrollTop - pos) > 3) pos = el.scrollTop // la persona movió la letra: se sigue desde ahí
      pos += (Math.max(1, total - start) / seconds) * speed * ((now - last) / 1000)
      last = now
      if (pos >= total) { el.scrollTop = total; setAutoId(null); return }
      el.scrollTop = pos
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [playing, columns, cur.id, cur.minutes, speed])

  useLayoutEffect(() => {
    const el = chartRef.current, info = infoRef.current
    if (!el || !info || !window.matchMedia('(max-height: 520px)').matches) return
    el.scrollTop = info.offsetHeight
  }, [cur.id, compact])

  const pickInstrument = (name: string | null) => {
    setPicked(name)
    setChosen(name)
    setMine(!!name)
    setPicking(false)
    setShift(0)
    try { if (name) localStorage.setItem(INSTR_KEY, name); else localStorage.removeItem(INSTR_KEY) } catch { /* solo en memoria */ }
  }

  const go = (n: number) => setI(n)

  // Metrónomo: pre-conteo antes de la canción (y, si se quiere, clic durante toda la canción). Al cambiar de canción puede dar el pre-conteo solo.
  const [click, setClick] = useState<StageClickSettings>(readStageClick)
  const [clickOpen, setClickOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const phone = vw < 700 // en el celular los controles de lectura van en un panel «Ajustes»: la letra manda
  const metro = useClickFor('stage')
  const setClickOpt = (p: Partial<StageClickSettings>) => setClick((c) => { const n = { ...c, ...p }; saveStageClick(n); return n })
  const countNow = () => { const bpm = songs[i]?.bpm; if (bpm) startClick('stage', bpm, { bars: click.bars, keep: click.keep, meter: songs[i]?.meter }) }
  const lastSong = useRef(0)
  useEffect(() => {
    if (lastSong.current === i) return
    lastSong.current = i
    stopClick()
    const bpm = songs[i]?.bpm
    if (click.auto && bpm) startClick('stage', bpm, { bars: click.bars, keep: click.keep, meter: songs[i]?.meter })
  }, [i, songs, click])
  useEffect(() => () => stopClick(), [])
  const resize = (d: number) => {
    // Con «Ajustar» activo, Aa lo suelta y sigue desde el tamaño que se estaba viendo: se puede agrandar y leer por páginas.
    const shown = fit ? Math.round(parseFloat(getComputedStyle(chartRef.current ?? document.body).fontSize)) || size : size
    if (fit) { setFit(false); remember(FIT_KEY, '0') }
    const n = Math.min(MAX_SIZE, Math.max(MIN_SIZE, shown + d))
    setSize(n); remember(SIZE_KEY, String(n))
  }

  async function rotate() {
    // Android (instalada o en pantalla completa) deja bloquear la orientación; iPhone no: ahí se gira la vista por CSS.
    if (locked || forced) {
      try { screen.orientation.unlock() } catch { /* sin bloqueo activo */ }
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
      setLocked(false); setForced(false)
      return
    }
    const landscape = window.matchMedia('(orientation: landscape)').matches
    try {
      if (!document.fullscreenElement) await document.documentElement.requestFullscreen()
      await (screen.orientation as ScreenOrientation & { lock: (o: string) => Promise<void> }).lock(landscape ? 'portrait' : 'landscape')
      setLocked(true)
    } catch {
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
      setForced(true)
    }
  }
  useEffect(() => () => {
    try { screen.orientation.unlock() } catch { /* nada que liberar */ }
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
  }, [])

  // Adelante / atrás: baja o cambia de página; al llegar al final pasa a la siguiente canción (así un pedal de página o las flechas bastan para todo el toque).
  // `guard`: con pedal o teclado, el último toque no salta de canción de golpe: avisa y pide pulsar otra vez (un salto sin querer en vivo es grave).
  const [endHint, setEndHint] = useState('')
  const armedAt = useRef(0)
  const move = (dir: 1 | -1, guard = false) => {
    const el = chartRef.current
    if (el && chart.length > 0) {
      if (columns === 2) {
        const atEnd = el.scrollLeft + el.clientWidth >= el.scrollWidth - 4
        const atStart = el.scrollLeft <= 4
        if (dir === 1 ? !atEnd : !atStart) { el.scrollBy({ left: dir * (el.clientWidth + COLUMN_GAP), behavior: 'smooth' }); return }
      } else {
        const atEnd = el.scrollTop + el.clientHeight >= el.scrollHeight - 4
        const atStart = el.scrollTop <= 4
        if (dir === 1 ? !atEnd : !atStart) { el.scrollBy({ top: dir * el.clientHeight * 0.85, behavior: 'smooth' }); return }
      }
    }
    const target = dir === 1 ? songs[i + 1] : songs[i - 1]
    if (!target) return
    if (guard && Date.now() - armedAt.current > 3000) {
      armedAt.current = Date.now()
      setEndHint(dir === 1 ? `Fin de la canción. Pulsa otra vez para pasar a «${target.title}»` : `Inicio de la canción. Pulsa otra vez para volver a «${target.title}»`)
      window.setTimeout(() => setEndHint(''), 3000)
      return
    }
    armedAt.current = 0; setEndHint('')
    go(dir === 1 ? i + 1 : i - 1)
  }
  // En pantallas táctiles, tocar el borde izquierdo de la letra va atrás y el derecho adelante (el centro no hace nada, para poder sujetar o desplazar).
  const tapPage = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!window.matchMedia('(pointer: coarse)').matches || (e.target as HTMLElement).closest('button, a')) return
    const r = e.currentTarget.getBoundingClientRect()
    const x = (e.clientX - r.left) / r.width
    if (x > 0.78) move(1, true); else if (x < 0.22) move(-1, true)
  }
  const moveRef = useRef(move)
  const resizeRef = useRef(resize)
  // Pedal en «Keyboard B»: Re Pág / Av Pág mueven la letra, Espacio la desplaza sola (o la pausa) y Enter pasa de canción; Enter sostenido vuelve a la anterior.
  const playRef = useRef(() => {})
  const skipRef = useRef<(dir: 1 | -1) => void>(() => {})
  useEffect(() => {
    moveRef.current = move; resizeRef.current = resize
    playRef.current = () => { if (chart.length > 0) togglePlay() }
    skipRef.current = (dir) => { if (songs[i + dir]) { armedAt.current = 0; setEndHint(''); go(i + dir) } }
  })
  useEffect(() => {
    let enterAt = 0
    const onButton = (e: KeyboardEvent) => e.target instanceof HTMLElement && !!e.target.closest('button, a')
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || !enterAt) return
      const held = performance.now() - enterAt >= HOLD_MS
      enterAt = 0
      skipRef.current(held ? -1 : 1)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return
      if ((e.key === ' ' || e.key === 'Enter') && onButton(e)) return // con teclado, activa el botón enfocado
      if (e.key === ' ') { e.preventDefault(); if (!e.repeat) playRef.current(); return }
      if (e.key === 'Enter') { e.preventDefault(); if (!e.repeat) enterAt = performance.now(); return }
      const dir = pageKey(e)
      if (dir) { e.preventDefault(); moveRef.current(dir, true) }
      else if (e.key === '+' || e.key === '=') resizeRef.current(2)
      else if (e.key === '-') resizeRef.current(-2)
      else if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('keyup', onKeyUp)
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('keyup', onKeyUp) }
  }, [onClose])

  // En iPhone, un pedal en modo teclado (Re Pág / Av Pág) puede desplazar la página de atrás en vez de la letra: se bloquea esa página
  // y el foco se queda en la letra, también al cambiar de canción o después de tocar un botón.
  const stageRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const html = document.documentElement, body = document.body
    const before = [html.style.overflow, body.style.overflow]
    html.style.overflow = 'hidden'; body.style.overflow = 'hidden'
    return () => { html.style.overflow = before[0]; body.style.overflow = before[1] }
  }, [])
  useEffect(() => {
    const focusChart = () => (chartRef.current ?? stageRef.current)?.focus({ preventScroll: true })
    focusChart()
    const onClick = (e: MouseEvent) => { if (e.detail > 0) focusChart() } // solo toques: con teclado el foco sigue en el botón
    window.addEventListener('click', onClick)
    return () => window.removeEventListener('click', onClick)
  }, [cur.id, compact, chart.length])

  const layoutControls = chart.length > 0 && (
    <>
      {vw >= 700 && (
        <button type="button" className={`btn sm ${columns === 2 ? 'on' : ''}`} aria-pressed={columns === 2} onClick={toggleCols} aria-label="Mostrar la letra en dos páginas"><Columns2 size={16} aria-hidden /> <span>2 págs</span></button>
      )}
      <button type="button" className={`btn sm ${fit ? 'on' : ''}`} aria-pressed={fit} onClick={toggleFit} aria-label="Ajustar toda la letra a la pantalla"><Scan size={16} aria-hidden /> <span>Ajustar</span></button>
      <button type="button" className={`btn sm ${playing ? 'on' : ''}`} aria-pressed={playing} onClick={togglePlay} aria-label={playing ? 'Pausar el desplazamiento automático' : 'Desplazar la letra sola, al ritmo de la canción'}>
        {playing ? <Pause size={16} aria-hidden /> : <Play size={16} aria-hidden />} <span>Auto</span>
      </button>
      {playing && (
        <>
          <button type="button" className="btn sm" onClick={() => setSpeed((v) => Math.max(0.5, Math.round((v - 0.25) * 100) / 100))} aria-label="Más lento"><Minus size={14} aria-hidden /></button>
          <span className="speed" aria-live="polite">{speed}×</span>
          <button type="button" className="btn sm" onClick={() => setSpeed((v) => Math.min(2, Math.round((v + 0.25) * 100) / 100))} aria-label="Más rápido"><Plus size={14} aria-hidden /></button>
        </>
      )}
    </>
  )

  const showInfo = () => {
    if (compact) { setFit(false); setCols(1); remember(FIT_KEY, '0'); remember(COLS_KEY, '1') }
    chartRef.current?.scrollTo({ top: 0, behavior: 'smooth' })
  }

  // Lo que va arriba de la letra: se desplaza junto con ella y sale solo al bajar.
  const infoNode = (
    <>
      {cur.before?.map((t) => <div key={t} className="stage-label" role="note"><b>Antes</b>{t}</div>)}
      <h1 className={`stage-title ${chart.length ? 'compact' : ''}`}>{cur.title}</h1>
      <div className="stage-artist">{cur.artist}</div>
      <span className="stage-break" aria-hidden />
      {cur.tags && cur.tags.length > 0 && <div className="stage-tags">{cur.tags.map((t) => <span key={t}>{t}</span>)}</div>}
      <div className="stage-chips">
        {cur.key && <span className="stage-chip key">{shift ? `${transposeChordLine(cur.key, shift)} (${transposeLabel(shift)})` : cur.key}</span>}
        <span className="stage-chip">{cur.bpm} bpm{cur.meter && cur.meter !== '4/4' ? ` · ${cur.meter}` : ''}</span>
        {cur.guest && <span className="stage-chip guest">Invitado: {cur.guest}</span>}
      </div>
      <dl className="stage-setup" aria-label={view ? `Lo que debes tener puesto (${view})` : 'Lo que hay que tener puesto'}>
        {setupRows.map((r) => (
          <div key={r.name} className={`${r.kind} ${r.changed ? 'changed' : ''}`}>
            <dt>{r.name}{r.changed && <em>Cambia</em>}</dt>
            <dd>{r.value}</dd>
          </div>
        ))}
      </dl>
      {cur.keyChanges.map((k, n) => <div key={n} className="stage-warn">Cambio de tono: {keyChangeLabel(k)}</div>)}
      {kind === 'rhythm' && sections.length > 0 && <p className="stage-structure"><b>Estructura</b>{sections.join(' · ')}</p>}
      {cur.personal && <p className="stage-mynote personal"><b>Mi anotación</b>{cur.personal}</p>}
      {myNote && <p className="stage-mynote"><b>Para ti · {view}</b>{myNote}</p>}
      {usefulNote(cur) && <p className="stage-notes" style={{ whiteSpace: 'pre-line' }}>{usefulNote(cur)}</p>}
      {cur.after?.map((t) => <div key={t} className="stage-label" role="note"><b>Al terminar</b>{t}</div>)}
      {others.length > 0 && (
        <ul className="stage-others" aria-label="Notas de los demás instrumentos">
          {others.map(([k, v]) => <li key={k}><b>{k}</b> {v}</li>)}
        </ul>
      )}
      {!phone && chart.length > 0 && hasChords && (
        <div className="stage-tools" role="group" aria-label="Tono de los acordes">
          <button className="btn" onClick={() => setShift((v) => Math.max(-11, v - 1))} aria-label="Bajar un semitono"><Minus size={18} aria-hidden /></button>
          <span aria-live="polite" aria-label={`Tono ${transposeLabel(shift)}`}>Tono {transposeLabel(shift)}</span>
          <button className="btn" onClick={() => setShift((v) => Math.min(11, v + 1))} aria-label="Subir un semitono"><Plus size={18} aria-hidden /></button>
        </div>
      )}
    </>
  )

  // Barra fina siempre a la vista junto a la letra: lo esencial de la canción y los controles de lectura.
  const miniBar = phone ? (
    <div className={`stage-mini phone-mini ${compact ? '' : 'sticky'}`}>
      <span className="mini-title"><b>{cur.title}</b>{cur.key ? ` · ${cur.key}` : ''} · {cur.bpm}{cur.meter && cur.meter !== '4/4' ? ` · ${cur.meter}` : ''}</span>
      <button type="button" className={`btn sm ${playing ? 'on' : ''}`} aria-pressed={playing} onClick={togglePlay} aria-label={playing ? 'Pausar el desplazamiento automático' : 'Desplazar la letra sola'}>
        {playing ? <Pause size={16} aria-hidden /> : <Play size={16} aria-hidden />} <span>Auto</span>
      </button>
    </div>
  ) : (
    <div className={`stage-mini ${compact ? '' : 'sticky'}`}>
      <span className="mini-title"><b>{cur.title}</b>{cur.key ? ` · ${cur.key}` : ''} · {cur.bpm} bpm</span>
      <span className="mini-actions">
        {columns === 2 && pageInfo.pages > 1 && (
          <>
            <button type="button" className="btn sm" disabled={pageInfo.page <= 1} onClick={() => move(-1)} aria-label="Página anterior"><ChevronLeft size={16} aria-hidden /></button>
            <span className="speed" role="status" aria-label={`Página ${pageInfo.page} de ${pageInfo.pages}`}>{pageInfo.page}/{pageInfo.pages}</span>
            <button type="button" className="btn sm" disabled={pageInfo.page >= pageInfo.pages} onClick={() => move(1)} aria-label="Página siguiente"><ChevronRight size={16} aria-hidden /></button>
          </>
        )}
        <button type="button" className="btn sm" onClick={() => resize(-3)} aria-label="Letra más pequeña"><Minus size={14} aria-hidden /></button>
        <span className="aa" aria-label={`Tamaño de letra ${Math.round(chartSize)}`}>{fit ? "Aa" : Math.round(chartSize)}</span>
        <button type="button" className="btn sm" onClick={() => resize(3)} aria-label="Letra más grande"><Plus size={14} aria-hidden /></button>
        {layoutControls}
        <button type="button" className="btn sm" onClick={showInfo} aria-label="Volver a la información de la canción">Info</button>
      </span>
    </div>
  )

  // «Después» son órdenes para quien mira: siempre lo suyo, aunque esté viendo la información de «Todo».
  const nextChanges = next ? withGearChanges(setupChanges(forMe(cur), forMe(next)), plan[i + 1], setupOf(forMe(next)).tuning) : []

  return (
    <div ref={stageRef} tabIndex={-1} className={`stage ${forced ? 'rotated' : ''}`} role="dialog" aria-modal="true" aria-label="Modo escenario"
      onTouchStart={(e) => setTouch({ x: e.touches[0].clientX, y: e.touches[0].clientY })} onTouchEnd={onSwipeEnd}>
      <div className="stage-top">
        <span>{i + 1} / {songs.length}{awake !== 'off' && <Sun size={13} aria-label="Pantalla encendida" style={{ marginLeft: 8, verticalAlign: -1, color: 'var(--amber)' }} />}</span>
        <div className="row" style={{ gap: 8 }}>
          {!phone && (
            <button className="btn" onClick={() => setPicking((v) => !v)} aria-expanded={picking} aria-label={view ? `Vista de ${view}. Cambiar de instrumento` : 'Elegir mi instrumento'}>
              {view ?? 'Mi vista'}
            </button>
          )}
          <button className={`btn ${metro.phase !== 'idle' ? 'primary' : ''}`} style={{ position: 'relative' }} onClick={() => { setClickOpen((v) => !v); setSettingsOpen(false) }} aria-expanded={clickOpen} aria-label={metro.phase === 'click' ? `Metrónomo sonando a ${metro.bpm} bpm` : 'Metrónomo y pre-conteo'}><Timer size={20} aria-hidden />{metro.phase === 'click' && <span className={`tempo-dot b${metro.beat}`} style={{ background: 'var(--amber-ink)' }} aria-hidden />}</button>
          {phone && <button className={`btn ${settingsOpen ? 'primary' : ''}`} onClick={() => { setSettingsOpen((v) => !v); setClickOpen(false) }} aria-expanded={settingsOpen} aria-label="Ajustes del escenario"><SlidersHorizontal size={20} aria-hidden /></button>}
          {canRotate && !phone && <button className="btn" onClick={() => void rotate()} aria-label="Girar la pantalla" aria-pressed={locked || forced}><RotateCw size={20} aria-hidden /></button>}
          <button className="btn" onClick={onClose} aria-label="Salir del modo escenario"><X size={20} aria-hidden /></button>
        </div>
      </div>
      {phone && settingsOpen && (
        <div className="stage-panel" role="group" aria-label="Ajustes del escenario">
          <div className="stage-panel-row">
            <span>Mi vista</span>
            <button type="button" className="btn sm" onClick={() => { setPicking((v) => !v); setSettingsOpen(false) }}>{view ?? 'Todo'} · cambiar</button>
          </div>
          {chart.length > 0 && (
            <div className="stage-panel-row">
              <span>Letra</span>
              <span className="ctl">
                <button type="button" className="btn sm" onClick={() => resize(-3)} aria-label="Letra más pequeña"><Minus size={16} aria-hidden /></button>
                <b aria-label={`Tamaño de letra ${Math.round(chartSize)}`}>{fit ? 'Aa' : Math.round(chartSize)}</b>
                <button type="button" className="btn sm" onClick={() => resize(3)} aria-label="Letra más grande"><Plus size={16} aria-hidden /></button>
                <button type="button" className={`btn sm ${fit ? 'on' : ''}`} aria-pressed={fit} onClick={toggleFit}><Scan size={16} aria-hidden /> Ajustar</button>
              </span>
            </div>
          )}
          {chart.length > 0 && hasChords && (
            <div className="stage-panel-row">
              <span>Tono</span>
              <span className="ctl">
                <button type="button" className="btn sm" onClick={() => setShift((v) => Math.max(-11, v - 1))} aria-label="Bajar un semitono"><Minus size={16} aria-hidden /></button>
                <b aria-live="polite">{transposeLabel(shift)}</b>
                <button type="button" className="btn sm" onClick={() => setShift((v) => Math.min(11, v + 1))} aria-label="Subir un semitono"><Plus size={16} aria-hidden /></button>
              </span>
            </div>
          )}
          {chart.length > 0 && (
            <div className="stage-panel-row">
              <span>Desplazar sola</span>
              <span className="ctl">
                {playing && <button type="button" className="btn sm" onClick={() => setSpeed((v) => Math.max(0.5, Math.round((v - 0.25) * 100) / 100))} aria-label="Más lento"><Minus size={16} aria-hidden /></button>}
                {playing && <b aria-live="polite">{speed}×</b>}
                {playing && <button type="button" className="btn sm" onClick={() => setSpeed((v) => Math.min(2, Math.round((v + 0.25) * 100) / 100))} aria-label="Más rápido"><Plus size={16} aria-hidden /></button>}
                <button type="button" className={`btn sm ${playing ? 'on' : ''}`} aria-pressed={playing} onClick={togglePlay}>{playing ? <Pause size={16} aria-hidden /> : <Play size={16} aria-hidden />} {playing ? 'Pausar' : 'Auto'}</button>
              </span>
            </div>
          )}
          <div className="stage-panel-actions">
            {chart.length > 0 && <button type="button" className="btn sm" onClick={() => { showInfo(); setSettingsOpen(false) }}>Ver info de la canción</button>}
            {canRotate && <button type="button" className="btn sm" aria-pressed={locked || forced} onClick={() => void rotate()}><RotateCw size={16} aria-hidden /> Girar pantalla</button>}
          </div>
        </div>
      )}
      {clickOpen && (
        <div className="stage-click" role="group" aria-label="Metrónomo">
          <button type="button" className={`btn ${metro.phase !== 'idle' ? '' : 'primary'}`} disabled={metro.phase === 'idle' && !cur.bpm} onClick={() => (metro.phase !== 'idle' ? stopClick() : countNow())}>
            {metro.phase !== 'idle' ? 'Parar' : cur.bpm ? `Contar y empezar · ${cur.bpm} bpm · ${meterSpec(cur.meter).id}` : 'Esta canción no tiene BPM'}
          </button>
          <label className="check-row"><input type="checkbox" checked={click.auto} onChange={(e) => setClickOpt({ auto: e.target.checked })} /><span>Pre-conteo automático al cambiar de canción</span></label>
          <label className="check-row"><input type="checkbox" checked={click.keep} onChange={(e) => setClickOpt({ keep: e.target.checked })} /><span>Seguir con el metrónomo durante la canción</span></label>
          <div className="stage-bars" role="group" aria-label="Largo del pre-conteo">
            {([1, 2] as const).map((n) => <button key={n} type="button" className={`btn ${click.bars === n ? 'primary' : ''}`} aria-pressed={click.bars === n} onClick={() => setClickOpt({ bars: n })}>{countLabel(n, cur.meter)}</button>)}
          </div>
        </div>
      )}
      {metro.phase === 'count' && (
        <button type="button" className="stage-count" onClick={() => stopClick()} aria-label="Cancelar el pre-conteo">
          <b aria-live="polite">{metro.beat || '·'}</b>
          <small>{metro.bpm} bpm · {meterSpec(cur.meter).id} · toca para cancelar</small>
        </button>
      )}
      {awake === 'off' && awakeNote && (
        <div className="stage-note" role="status">
          <span>Este navegador no dejó mantener la pantalla encendida. Sube el tiempo de apagado de pantalla en los ajustes del teléfono.</span>
          <button type="button" className="btn sm" onClick={() => setAwakeNote(false)}>Entendido</button>
        </div>
      )}
      {(picking || !who) && (
        <div className="stage-pick" role="group" aria-label="Qué tocas">
          <span>{who ? 'Ver lo mío:' : '¿Qué tocas? Así ves solo lo tuyo:'}</span>
          {instrumentOptions.filter((o) => o !== 'Otro').map((o) => (
            <button key={o} type="button" className={`tag ${view === o ? 'key' : ''}`} aria-pressed={view === o} onClick={() => pickInstrument(o)}>{o}</button>
          ))}
          <button type="button" className={`tag ${!view && who ? 'key' : ''}`} onClick={() => { setMine(false); setPicking(false) }}>Todo</button>
        </div>
      )}
      <div className={`stage-main ${chart.length ? 'has-chart' : ''}`}>
        {chart.length === 0 && <div className="stage-info">{infoNode}</div>}
        {chart.length > 0 && compact && miniBar}
        {chart.length > 0 && (
          <div key={cur.id} ref={chartRef} className={`chart ${hasChords ? 'mono' : 'prose'} ${columns === 2 ? 'cols2' : ''} ${fit && pageInfo.pages === 1 ? 'fitted' : ''} ${playing ? 'auto' : ''}`} style={{ fontSize: fit ? undefined : chartSize }} tabIndex={0} aria-label="Letra y acordes" onScroll={measurePages} onClick={tapPage}>
            {!compact && <div ref={infoRef} className="stage-info in-scroll">{infoNode}</div>}
            {!compact && miniBar}
            {blocks.map((b, n) => b.kind === 'gap' ? <div key={n} className="chart-gap" />
              : b.kind === 'section' ? <div key={n} className="chart-section">{b.text}</div>
              : b.kind === 'cue' ? <div key={n} className="chart-cue">{b.text}</div>
              : b.kind === 'line' ? <div key={n} className="chart-lyric">{b.text}</div>
              : (
                <div key={n} className="chart-pair">
                  {b.lines.map((l, k) => (l.chords && !l.text.trim() && b.lines.length > 1) ? null : <div key={k} className={l.chords ? 'chart-chords' : 'chart-lyric'}>{l.text || ' '}</div>)}
                </div>
              ))}
          </div>
        )}
      </div>
      {nextChanges.length > 0 && (
        <div className="stage-banners" role="alert">
          <span className="stage-after">Después</span>
          {nextChanges.map((c) => <div key={c.kind + c.text} className={`stage-banner ${c.kind}`}>{c.text}</div>)}
        </div>
      )}
      <div className="stage-next">
        {next ? (
          <>
            <span>Sigue: {next.before && next.before.length > 0 && <em>{next.before.join(' · ')} → </em>}<b>{next.title}</b></span>
          </>
        ) : <span>Última canción</span>}
      </div>
      {endHint && <div className="stage-endhint" role="status">{endHint}</div>}
      <div className="stage-nav">
        {columns === 2 && pageInfo.pages > 1 ? (
          <>
            <button className="btn" disabled={pageInfo.page <= 1 && i === 0} onClick={() => move(-1)}><ChevronLeft size={28} aria-hidden /> {pageInfo.page > 1 ? `Página ${pageInfo.page - 1}` : 'Canción anterior'}</button>
            <button className="btn primary" disabled={pageInfo.page >= pageInfo.pages && i === songs.length - 1} onClick={() => move(1)}>{pageInfo.page < pageInfo.pages ? `Página ${pageInfo.page + 1}` : 'Canción siguiente'} <ChevronRight size={28} aria-hidden /></button>
          </>
        ) : (
          <>
            <button className="btn" disabled={i === 0} onClick={() => go(i - 1)}><ChevronLeft size={28} aria-hidden /> Anterior</button>
            <button className="btn primary" disabled={i === songs.length - 1} onClick={() => go(i + 1)}>Siguiente <ChevronRight size={28} aria-hidden /></button>
          </>
        )}
      </div>
    </div>
  )
}
