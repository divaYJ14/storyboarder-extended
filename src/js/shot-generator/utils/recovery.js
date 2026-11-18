// Recovery: the unsaved scene state is written (throttled) to a file in the userData folder,
// one file per board (<userData>/recovery/<board-uid>.json). The next time the same board is opened, the
// Shot Generator offers to restore that state (components/RecoveryNotice). "Save to Board" (MARK_SAVED) deletes the file.
// What is saved is getSerializedState (world, objects, active camera) – the same data that goes into the board.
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

// Writes the current state if it differs from the saved one. Returns true if something was written.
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

// Call before discarding the scene (board change, reload, close)
export const flush = state => write(state)

// Dev hook for automated checks
if (typeof window !== 'undefined' && process.env.NODE_ENV === 'development') window.__recovery = { read, remove, write, hashOf, folder, serialize: getSerializedState, isDirty: getIsSceneDirty }
