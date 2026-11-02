// Texte, Bilder und Einstellung fuer die Shot-Hinweise (Tooltips an Size/Angle/Framing-Chips).
// Texte aus planung/mockups/ui-konzept/tooltips-v1.html.
import { useState, useEffect } from 'react'

// Varianten: text (A), picture (B, Standard), preview (C)
const MODES = ['text', 'picture', 'preview']
const KEY = 'sg.shotHints'
const EVENT = 'sg:shot-hints-changed'

const getShotHintsMode = () => {
  try {
    let v = localStorage.getItem(KEY)
    if (MODES.includes(v)) return v
  } catch (e) {}
  return 'picture'
}

const setShotHintsMode = mode => {
  try { localStorage.setItem(KEY, mode) } catch (e) {}
  window.dispatchEvent(new Event(EVENT))
}

const useShotHintsMode = () => {
  const [mode, setMode] = useState(getShotHintsMode)
  useEffect(() => {
    const on = () => setMode(getShotHintsMode())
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
  'Two shot': { name: 'Two shot', text: 'Both people in the frame, side by side.', soon: true },
  POV: { name: 'Point of view', text: 'What the person sees, through their eyes.', soon: true },
}

export { HINTS, IMG, MODES, getShotHintsMode, setShotHintsMode, useShotHintsMode }
