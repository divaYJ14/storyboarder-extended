// Seitenverhaeltnis-Overlay im Shot-camera-Panel (S5): Rahmen fuer 2.39, 1.85, 4:3, 5:4 oder ein eigenes Format.
// Das Projektformat bleibt das Bild; der Rahmen ist nur eine Hilfe auf dem Bildschirm (nicht im Board-Export).
// Gemerkt wird die Wahl je Projekt (Pfad der .storyboarder-Datei) in localStorage `sg.frame.<pfad>`, NICHT in den
// Szenendaten: Welt/Objekte gehen in getSerializedState (Dirty-Check, Board-Datei) – ein Anzeigehelfer soll weder
// "ungespeichert" melden noch in jedes Board geschrieben werden, und er gilt fuer alle Boards des Projekts.
import { useState, useEffect } from 'react'

export const FRAME_PRESETS = [
  { key: '2.39', label: '2.39', ratio: 2.39, hint: '2.39:1' },
  { key: '1.85', label: '1.85', ratio: 1.85, hint: '1.85:1' },
  { key: '4:3', label: '4:3', ratio: 4 / 3, hint: '1.33:1' },
  { key: '5:4', label: '5:4', ratio: 5 / 4, hint: '1.25:1' }
]

// "2.2", "2,2", "2.39:1", "21:9", "21/9" -> { ratio, label } oder null
export const parseRatio = text => {
  const t = String(text == null ? '' : text).trim().replace(',', '.')
  const num = '(\\d+(?:\\.\\d+)?)'
  let m = t.match(new RegExp('^' + num + '\\s*[:/]\\s*' + num + '$'))
  let ratio, label
  if (m) {
    const a = parseFloat(m[1]), b = parseFloat(m[2])
    if (!(b > 0)) return null
    ratio = a / b
    label = m[1] + ':' + m[2]
  } else if ((m = t.match(new RegExp('^' + num + '$')))) {
    ratio = parseFloat(m[1])
    label = String(parseFloat(m[1]))
  } else return null
  if (!(ratio >= 0.2 && ratio <= 10)) return null
  return { ratio, label }
}

const KEY = path => 'sg.frame.' + (path || '')
const load = path => {
  let saved = {}
  try { saved = JSON.parse(localStorage.getItem(KEY(path))) || {} } catch (e) {}
  return { mode: typeof saved.mode === 'string' ? saved.mode : 'off', custom: typeof saved.custom === 'string' ? saved.custom : '' }
}

// Aufgeloeste Form fuer die Anzeige: { mode, custom, ratio, label } (ratio null = aus)
export const resolve = ({ mode, custom }) => {
  if (mode === 'custom') {
    const p = parseRatio(custom)
    return p ? { mode, custom, ratio: p.ratio, label: p.label } : { mode: 'off', custom, ratio: null, label: '' }
  }
  const preset = FRAME_PRESETS.find(p => p.key === mode)
  return preset ? { mode, custom, ratio: preset.ratio, label: preset.label } : { mode: 'off', custom, ratio: null, label: '' }
}

let current = { path: undefined, ...load(undefined) }
const listeners = new Set()

const sync = path => {
  if (current.path !== path) current = { path, ...load(path) }
  return current
}
export const setFrame = (path, mode, custom) => {
  const next = { path, mode, custom: custom != null ? custom : sync(path).custom }
  current = next
  try { localStorage.setItem(KEY(path), JSON.stringify({ mode: next.mode, custom: next.custom })) } catch (e) {}
  listeners.forEach(fn => fn(next))
}

export const useFrame = path => {
  const [, force] = useState(0)
  useEffect(() => {
    const fn = () => force(n => n + 1)
    listeners.add(fn)
    return () => listeners.delete(fn)
  }, [])
  return resolve(sync(path))
}

if (typeof window !== 'undefined' && process.env.NODE_ENV === 'development') window.__frame = { setFrame, parseRatio, get: () => current }
