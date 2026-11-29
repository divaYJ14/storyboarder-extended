// Compass in the free view: on/off setting (Storyboarder prefs key shotGeneratorCompass, default off).
// Same route as shotHints.js: the preferences window writes the key, main.js forwards
// 'prefs:change' as 'shot-generator:prefs-change'; on focus the prefs are re-read.
import { useState, useEffect } from 'react'

const PREF_KEY = 'shotGeneratorCompass'
const EVENT = 'sg:compass-changed'

let prefsModule = null
const prefs = () => {
  if (prefsModule === null) {
    try { prefsModule = require('@electron/remote').require('./prefs') } catch (e) { prefsModule = false }
  }
  return prefsModule || null
}

const read = () => {
  const p = prefs()
  try { return !!(p && p.getPrefs('compass')[PREF_KEY]) } catch (e) { return false }
}

let cached = null
const getCompassPref = () => {
  if (cached === null) cached = read()
  return cached
}

const refresh = value => {
  const next = typeof value === 'boolean' ? value : read()
  if (next !== cached) { cached = next; window.dispatchEvent(new Event(EVENT)) }
}

let listening = false
const listen = () => {
  if (listening) return
  listening = true
  try {
    require('electron').ipcRenderer.on('shot-generator:prefs-change', (e, changed) => {
      if (changed && PREF_KEY in changed) refresh(changed[PREF_KEY])
    })
  } catch (err) {}
  window.addEventListener('focus', () => refresh())
}

const useCompassPref = () => {
  const [on, setOn] = useState(getCompassPref)
  useEffect(() => {
    listen()
    const h = () => setOn(getCompassPref())
    window.addEventListener(EVENT, h)
    return () => window.removeEventListener(EVENT, h)
  }, [])
  return on
}

export { PREF_KEY, getCompassPref, useCompassPref }
