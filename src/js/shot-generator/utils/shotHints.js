// Texts, images and setting for the shot hints (tooltips on the size/angle/framing chips).
// Texts taken from the UI concept.
import { useState, useEffect } from 'react'

// Variants: text (A), picture (B, default), preview (C)
// The setting lives in the Storyboarder prefs (key shotGeneratorShotHints, default in src/js/prefs.js);
// the preferences window (main window side) writes the same key and reports changes via
// 'prefs:change' -> main.js -> 'shot-generator:prefs-change'. The old localStorage value sg.shotHints is migrated once.
const MODES = ['text', 'picture', 'preview']
const PREF_KEY = 'shotGeneratorShotHints'
const OLD_KEY = 'sg.shotHints'
const EVENT = 'sg:shot-hints-changed'
const DEFAULT = 'picture'

let prefsModule = null
const prefs = () => {
  if (prefsModule === null) {
    try { prefsModule = require('@electron/remote').require('./prefs') } catch (e) { prefsModule = false }
  }
  return prefsModule || null
}

let cached = null
const readMode = () => {
  const p = prefs()
  try {
    const v = p && p.getPrefs('shot-hints')[PREF_KEY]
    if (MODES.includes(v)) return v
  } catch (e) {}
  return null
}

// Old localStorage value (sg.shotHints) -> prefs, then delete it. Runs on the first read and when someone
// sets the old value together with the event (older test scripts).
const migrate = () => {
  try {
    const old = localStorage.getItem(OLD_KEY)
    if (old === null) return
    localStorage.removeItem(OLD_KEY)
    if (!MODES.includes(old)) return
    const p = prefs()
    if (p) p.set(PREF_KEY, old, true)
    cached = old
  } catch (e) {}
}

const getShotHintsMode = () => {
  if (cached === null) {
    cached = readMode() || DEFAULT
    migrate()
  }
  return cached
}

const refresh = value => {
  const next = MODES.includes(value) ? value : (readMode() || DEFAULT)
  if (next !== cached) { cached = next; window.dispatchEvent(new Event(EVENT)) }
}

const setShotHintsMode = mode => {
  const p = prefs()
  try { p && p.set(PREF_KEY, mode, true) } catch (e) {}
  refresh(mode)
}

// React live to changes: IPC from the preferences window and focus (re-read prefs)
let listening = false
const listen = () => {
  if (listening) return
  listening = true
  try {
    require('electron').ipcRenderer.on('shot-generator:prefs-change', (e, changed) => {
      refresh(changed && changed[PREF_KEY])
    })
  } catch (err) {}
  window.addEventListener('focus', () => refresh())
}

const useShotHintsMode = () => {
  const [mode, setMode] = useState(getShotHintsMode)
  useEffect(() => {
    listen()
    const on = () => { migrate(); setMode(getShotHintsMode()) }
    window.addEventListener(EVENT, on)
    return () => window.removeEventListener(EVENT, on)
  }, [])
  return mode
}

const IMG = './img/shot-generator/shot-hints/'

const HINTS = {
  // Size
  WS: { name: 'Wide shot', text: 'Whole place, people small. Shows where we are.', img: 'm1-totale.png' },
  FS: { name: 'Full shot', text: 'Head to toe. Body language and movement.', img: 'm1-totale.png' },
  MS: { name: 'Medium shot', text: 'Waist up. Talking, gestures.', img: 'm3-nah.png' },
  MCU: { name: 'Medium close-up', text: 'Chest up. Face leads, background still readable.', img: 'm3-nah.png' },
  CU: { name: 'Close-up', text: 'Head and shoulders. The face fills the frame.', img: 'm3-nah.png' },
  ECU: { name: 'Extreme close-up', text: 'Eyes, mouth, a hand. Maximum intensity.', img: 'm3-nah.png' },
  // Angle
  Low: { name: 'Low angle', text: 'Camera below the eyes, looking up. Subject feels strong.', img: 'm7-untersicht.png' },
  Eye: { name: 'Eye level', text: 'Camera at eye height. Neutral, on equal terms.', img: 'm3-nah.png' },
  High: { name: 'High angle', text: 'Camera above, looking down. Subject feels small.', img: 'm4-aufsicht.png' },
  Overhead: { name: 'Overhead', text: 'Straight down from above. Overview, patterns, distance.', img: 'm5-draufsicht.png' },
  // Framing
  Single: { name: 'Single', text: 'One person alone in the frame.', img: 'm3-nah.png' },
  OTS: { name: 'Over the shoulder', text: "Past one person's shoulder onto the other. Classic for dialogue.", img: 'm2-ots.png' },
  'Two shot': { name: 'Two shot', text: 'Both people in the frame, side by side.', img: 'm3-nah.png' },
  POV: { name: 'Point of view', text: 'What the person sees, through their eyes.', img: 'm3-nah.png' },
}

export { HINTS, IMG, MODES, PREF_KEY, getShotHintsMode, setShotHintsMode, useShotHintsMode }
