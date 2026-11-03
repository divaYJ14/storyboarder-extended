// Wiederherstellung (S5): der ungespeicherte Szenenstand wird gedrosselt in eine Datei im userData-Ordner geschrieben,
// je Board eine Datei (<userData>/recovery/<board-uid>.json). Beim naechsten Oeffnen desselben Boards bietet der
// Shot Generator an, den Stand zurueckzuholen (components/RecoveryNotice). "Save to Board" (MARK_SAVED) loescht die Datei.
// Gespeichert wird getSerializedState (Welt, Objekte, aktive Kamera) – dieselben Daten, die auch ins Board gehen.
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')
const { app } = require('@electron/remote')

const { getSerializedState, getIsSceneDirty } = require('../../shared/reducers/shot-generator')

export const AUTOSAVE_MS = 5000

const folder = () => path.join(app.getPath('userData'), 'recovery')
const fileFor = uid => path.join(folder(), String(uid).replace(/[^\w.-]/g, '_') + '.json')

export const hashOf = serialized => crypto.createHash('sha1').update(JSON.stringify(serialized)).digest('base64')

const emit = () => { try { window.dispatchEvent(new Event('sg:recovery-changed')) } catch (e) {} }

export const read = uid => {
  if (!uid) return null
  try {
    const file = fileFor(uid)
    if (!fs.existsSync(file)) return null
    const rec = JSON.parse(fs.readFileSync(file, 'utf8'))
    return rec && rec.data && rec.data.sceneObjects ? rec : null
  } catch (e) { return null }
}

export const remove = uid => {
  if (!uid) return
  try {
    const file = fileFor(uid)
    if (fs.existsSync(file)) { fs.unlinkSync(file); emit() }
  } catch (e) {}
}

// Schreibt den aktuellen Stand, wenn er vom gespeicherten abweicht. Gibt true zurueck, wenn geschrieben wurde.
export const write = state => {
  const uid = state.board && state.board.uid
  if (!uid || !getIsSceneDirty(state)) return false
  try {
    const data = getSerializedState(state)
    const rec = {
      version: 1,
      boardUid: uid,
      project: state.meta.storyboarderFilePath || null,
      savedAt: Date.now(),
      hash: hashOf(data),
      data
    }
    fs.mkdirSync(folder(), { recursive: true })
    const file = fileFor(uid)
    const tmp = file + '.tmp'
    fs.writeFileSync(tmp, JSON.stringify(rec))
    fs.renameSync(tmp, file)
    return true
  } catch (e) {
    console.error('recovery: could not write', e)
    return false
  }
}

// Vor dem Verwerfen der Szene (Board-Wechsel, Neuladen, Schliessen) aufrufen
export const flush = state => write(state)

// Dev-Hook fuer Pruefungen (.claude/pruefung/evals/wuensche-s5.js)
if (typeof window !== 'undefined' && process.env.NODE_ENV === 'development') window.__recovery = { read, remove, write, hashOf, folder, serialize: getSerializedState, isDirty: getIsSceneDirty }
