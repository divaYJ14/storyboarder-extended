// Panel system: layout presets, chosen views and split ratios.
// State module-wide + localStorage (`sg.layout`); toolbar, editor and PanelSystem listen via a hook.
import { useState, useEffect } from 'react'

// areas: grid rows (2 columns x 2 rows), colSide: which column holds the horizontal divider
// fitShot: the shot image row follows the project format exactly (no bars) instead of a draggable divider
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
// Version of the saved state: older states start once in Build (Block was merged into Build)
const VERSION = 2

// Views a panel can show (shot is fixed)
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
  // Every start begins in Build; views and splits per preset stay saved
  const layout = DEFAULT_LAYOUT
  const prefs = { v: VERSION, layout, views: {}, shares: {}, swaps: {} }
  LAYOUT_ORDER.forEach(n => {
    // Build always starts in the default arrangement (free view large on the left); the other presets keep their views/swaps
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
// Set a panel's view. Exclusive views don't appear twice: free -> the other panel shows All cameras,
// otherwise both panels swap.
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
// Panel swaps its place in the grid with the shot image (null = default arrangement). The panels themselves stay
// mounted, only the grid areas change – that way the main canvas is preserved.
export const swapWithShot = (panel) => {
  const name = prefs.layout
  const next = SLOTS.includes(panel) ? panel : null
  if ((prefs.swaps[name] || null) === next) return
  prefs = { ...prefs, swaps: { ...prefs.swaps, [name]: next } }
  emit()
}
// Grid area of a panel, taking the swap into account
export const areaOf = (p, pid) => {
  const sw = p.swaps && p.swaps[p.layout]
  if (!sw) return pid
  if (pid === 'shot') return sw
  if (pid === sw) return 'shot'
  return pid
}
// Choose the view in the panel currently at place `area` (also at the shot image's place)
// View selection in a panel header; every panel (including the shot image) has the same selector
export const chooseViewAt = (pid, view) => {
  const sw = prefs.swaps[prefs.layout] || null
  if (view === 'shot') {
    // this panel should show the shot image: swap places with the shot image (or undo the swap)
    if (pid !== 'shot') swapWithShot(pid === sw ? null : pid)
    return
  }
  if (pid !== 'shot') { setPanelView(pid, view); return }
  // another view at the shot image's place: the panel already showing it (otherwise the last swapped one
  // or p1) moves to this place; the shot image goes to its place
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
