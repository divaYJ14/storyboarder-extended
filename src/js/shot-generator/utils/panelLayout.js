// Panel-System: Layout-Vorlagen, gewaehlte Ansichten und Teilungsverhaeltnisse.
// Zustand modulweit + localStorage (`sg.layout`); Toolbar, Editor und PanelSystem lauschen per Hook.
import { useState, useEffect } from 'react'

// areas: Grid-Zeilen (2 Spalten x 2 Zeilen), colSide: in welcher Spalte die waagerechte Trennlinie liegt
// fitShot: die Zeile des Shot-Bilds folgt exakt dem Projektformat (keine Balken) statt einer ziehbaren Trennlinie
export const LAYOUTS = {
  build: {
    label: 'Build', areas: [['p1', 'shot'], ['p1', 'p2']], rowCol: 1, fitShot: true,
    views: { p1: 'free', p2: 'top' }, share: { col: 0.64, row: 0.5 }
  },
  shoot: {
    label: 'Shoot', areas: [['shot', 'p1'], ['shot', 'p2']], rowCol: 1,
    views: { p1: 'top', p2: 'free' }, share: { col: 0.62, row: 0.45 }
  },
  compare: {
    label: 'Compare', areas: [['p1', 'p2'], ['shot', 'p2']], rowCol: 0,
    views: { p1: 'cameras', p2: 'top' }, share: { col: 0.78, row: 0.5 }
  },
  monitors: {
    label: '2 monitors', areas: [['shot', 'p1'], ['shot', 'p2']], rowCol: 1,
    views: { p1: 'top', p2: 'free' }, share: { col: 0.62, row: 0.45 }
  }
}
export const LAYOUT_ORDER = ['build', 'shoot', 'compare', 'monitors']
export const DEFAULT_LAYOUT = 'build'
// Version des gespeicherten Zustands: aeltere Staende starten einmal in Build (Block ist in Build aufgegangen)
const VERSION = 2

// Ansichten, die ein Panel zeigen kann (shot ist fest)
export const VIEWS = {
  cameras: { label: 'All cameras', hint: 'grid', group: 'through' },
  top: { label: 'Top view', hint: 'plan', group: 'set' },
  free: { label: 'Free view', hint: 'orbit', group: 'set' },
  explorer: { label: 'Shot Explorer', hint: 'Ctrl+J', group: 'tools' },
  poses: { label: 'Pose library', hint: '', group: 'tools' }
}

const KEY = 'sg.layout'
const SLOTS = ['p1', 'p2']
const clamp = v => Math.min(0.8, Math.max(0.2, v))

const load = () => {
  let saved = {}
  try { saved = JSON.parse(localStorage.getItem(KEY)) || {} } catch (e) {}
  // Jeder Start beginnt in Build (Rundgang Teil 2, Punkt 2); Ansichten und Teilungen je Vorlage bleiben gespeichert
  const layout = DEFAULT_LAYOUT
  const prefs = { v: VERSION, layout, views: {}, shares: {}, swaps: {} }
  LAYOUT_ORDER.forEach(n => {
    // Build startet immer in der Grundanordnung (freier Blick links groß); die anderen Vorlagen behalten Ansichten/Tausch
    const fresh = n === DEFAULT_LAYOUT
    const sv = (!fresh && saved.views && saved.views[n]) || {}
    const sw = (!fresh && saved.swaps && saved.swaps[n]) || null
    prefs.swaps[n] = sw && SLOTS.includes(sw) ? sw : null
    const ok = v => VIEWS[v] ? v : null
    prefs.views[n] = { p1: ok(sv.p1) || LAYOUTS[n].views.p1, p2: ok(sv.p2) || LAYOUTS[n].views.p2 }
    const ss = (saved.shares && saved.shares[n]) || {}
    prefs.shares[n] = {
      col: typeof ss.col === 'number' ? clamp(ss.col) : LAYOUTS[n].share.col,
      row: typeof ss.row === 'number' ? clamp(ss.row) : LAYOUTS[n].share.row
    }
  })
  return prefs
}

let prefs = load()
const listeners = new Set()
const emit = () => {
  try { localStorage.setItem(KEY, JSON.stringify(prefs)) } catch (e) {}
  listeners.forEach(fn => fn(prefs))
}

export const getPrefs = () => prefs
export const setLayout = name => { if (LAYOUTS[name] && prefs.layout !== name) { prefs = { ...prefs, layout: name }; emit() } }
// Ansicht eines Panels setzen. Exklusive Ansichten wandern nicht doppelt: free -> das andere Panel zeigt All cameras,
// sonst tauschen beide Panels.
export const setPanelView = (panel, view) => {
  const name = prefs.layout
  const cur = prefs.views[name]
  if (!VIEWS[view] || cur[panel] === view) return
  const other = panel === 'p1' ? 'p2' : 'p1'
  const next = { ...cur, [panel]: view }
  if (view !== 'cameras' && cur[other] === view) next[other] = view === 'free' ? 'cameras' : cur[panel]
  prefs = { ...prefs, views: { ...prefs.views, [name]: next } }
  emit()
}
// Panel tauscht seinen Platz im Raster mit dem Shot-Bild (null = Grundanordnung). Die Panels selbst bleiben
// gemountet, nur die Grid-Flaechen wechseln – so bleibt die Haupt-Canvas erhalten.
export const swapWithShot = (panel) => {
  const name = prefs.layout
  const next = SLOTS.includes(panel) ? panel : null
  if ((prefs.swaps[name] || null) === next) return
  prefs = { ...prefs, swaps: { ...prefs.swaps, [name]: next } }
  emit()
}
// Grid-Flaeche eines Panels unter Beruecksichtigung des Tauschs
export const areaOf = (p, pid) => {
  const sw = p.swaps && p.swaps[p.layout]
  if (!sw) return pid
  if (pid === 'shot') return sw
  if (pid === sw) return 'shot'
  return pid
}
// Ansicht im Panel waehlen, das gerade am Platz `area` sitzt (auch am Platz des Shot-Bilds)
// Ansichtswahl im Kopf eines Panels; jedes Panel (auch das Shot-Bild) hat denselben Waehler
export const chooseViewAt = (pid, view) => {
  const sw = prefs.swaps[prefs.layout] || null
  if (view === 'shot') {
    // dieses Panel soll das Shot-Bild zeigen: Platz mit dem Shot-Bild tauschen (bzw. Tausch aufheben)
    if (pid !== 'shot') swapWithShot(pid === sw ? null : pid)
    return
  }
  if (pid !== 'shot') { setPanelView(pid, view); return }
  // am Platz des Shot-Bilds eine andere Ansicht: das Panel, das sie schon zeigt (sonst das zuletzt getauschte
  // bzw. p1), wechselt an diesen Platz; das Shot-Bild geht an dessen Platz
  const v = currentViews(prefs)
  const target = v.p1 === view ? 'p1' : v.p2 === view ? 'p2' : (sw || 'p1')
  setPanelView(target, view)
  swapWithShot(target)
}
export const setShare = (key, value) => {
  const name = prefs.layout
  prefs = { ...prefs, shares: { ...prefs.shares, [name]: { ...prefs.shares[name], [key]: clamp(value) } } }
  emit()
}

export const currentViews = p => p.views[p.layout]
export const showsView = (p, view) => { const v = currentViews(p); return v.p1 === view || v.p2 === view }

export const usePanelPrefs = () => {
  const [p, setP] = useState(prefs)
  useEffect(() => { listeners.add(setP); setP(prefs); return () => listeners.delete(setP) }, [])
  return p
}
