// Texte, Bilder und Einstellung fuer die Shot-Hinweise (Tooltips an Size/Angle/Framing-Chips).
// Texte aus planung/mockups/ui-konzept/tooltips-v1.html.
import { useState, useEffect } from 'react'

// Varianten: text (A), picture (B, Standard), preview (C)
// Einstellung steht in den Storyboarder-Prefs (Key shotGeneratorShotHints, Standard in src/js/prefs.js);
// das Preferences-Fenster (Hauptfenster-Spur) schreibt denselben Key und meldet Aenderungen per
// 'prefs:change' -> main.js -> 'shot-generator:prefs-change'. Alter localStorage-Wert sg.shotHints wird einmal uebernommen.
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

// Alter localStorage-Wert (sg.shotHints) -> Prefs, danach loeschen. Laeuft beim ersten Lesen und wenn jemand
// den alten Wert samt Ereignis setzt (aeltere Pruefskripte).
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

// Live auf Aenderungen reagieren: IPC aus dem Preferences-Fenster und Fokus (Prefs neu lesen)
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
