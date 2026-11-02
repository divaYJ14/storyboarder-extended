// Panel-System: Layout-Vorlagen, gewaehlte Ansichten und Teilungsverhaeltnisse.
// Zustand modulweit + localStorage (`sg.layout`); Toolbar, Editor und PanelSystem lauschen per Hook.
import { useState, useEffect } from 'react'

// areas: Grid-Zeilen (2 Spalten x 2 Zeilen), colSide: in welcher Spalte die waagerechte Trennlinie liegt
export const LAYOUTS = {
  shoot: {
    label: 'Shoot', areas: [['shot', 'p1'], ['shot', 'p2']], rowCol: 1,
    views: { p1: 'top', p2: 'free' }, share: { col: 0.62, row: 0.45 }
  },
  block: {
    label: 'Block', areas: [['p1', 'p2'], ['p1', 'shot']], rowCol: 1,
    views: { p1: 'free', p2: 'top' }, share: { col: 0.62, row: 0.6 }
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
export const LAYOUT_ORDER = ['shoot', 'block', 'compare', 'monitors']

// Ansichten, die ein Panel zeigen kann (shot ist fest)
export const VIEWS = {
  cameras: { label: 'All cameras', hint: 'grid', group: 'through' },
  top: { label: 'Top view', hint: 'plan', group: 'set' },
  free: { label: 'Free view', hint: 'orbit', group: 'set' },
  explorer: { label: 'Shot Explorer', hint: 'Ctrl+J', group: 'tools' },
  poses: { label: 'Pose library', hint: '', group: 'tools' }
}

const KEY = 'sg.layout'
const clamp = v => Math.min(0.8, Math.max(0.2, v))

const load = () => {
  let saved = {}
  try { saved = JSON.parse(localStorage.getItem(KEY)) || {} } catch (e) {}
  const prefs = { layout: LAYOUTS[saved.layout] ? saved.layout : 'shoot', views: {}, shares: {} }
  LAYOUT_ORDER.forEach(n => {
    const sv = (saved.views && saved.views[n]) || {}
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
