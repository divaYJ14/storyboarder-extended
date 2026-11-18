// Recovery: writes the unsaved state away (throttled) and offers it the next time
// the board is opened: "Unsaved changes from <time> found · Restore · Discard" (look of the notifications at the bottom right).
// File logic: utils/recovery.js. Removal after "Save to Board" is done by the store middleware in window.js.
import React, { useEffect, useRef, useState, useCallback } from 'react'
import ReactDOM from 'react-dom'
import { useStore } from 'react-redux'
import {
  getSerializedState, getIsSceneDirty, updateSceneFromXR, getHash
} from '../../../shared/reducers/shot-generator'
import * as recovery from '../../utils/recovery'

const timeText = ts => {
  const d = new Date(ts)
  const hm = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  return d.toDateString() === new Date().toDateString() ? hm : d.toLocaleDateString() + ' ' + hm
}

const RecoveryNotice = () => {
  const store = useStore()
  const [rec, setRec] = useState(null)
  const pending = useRef(false)
  const [host, setHost] = useState(null)

  useEffect(() => { setHost(document.querySelector('.notifications')) }, [])

  // Check whether a newer state exists for the loaded board
  const check = useCallback(() => {
    const state = store.getState()
    const uid = state.board && state.board.uid
    const r = uid ? recovery.read(uid) : null
    if (!r) { pending.current = false; setRec(null); return }
    // identical to the loaded state: nothing to restore
    if (r.hash === recovery.hashOf(getSerializedState(state))) {
      recovery.remove(uid)
      pending.current = false
      setRec(null)
      return
    }
    pending.current = true
    setRec(r)
  }, [store])

  useEffect(() => {
    check()
    window.addEventListener('sg:board-loaded', check)
    window.addEventListener('sg:recovery-changed', check)
    return () => {
      window.removeEventListener('sg:board-loaded', check)
      window.removeEventListener('sg:recovery-changed', check)
    }
  }, [check])

  // Autosave: after a change, write at most every 5 s. While a notice is open,
  // the found file stays untouched (otherwise the older state would be lost).
  useEffect(() => {
    let last = store.getState().undoable.present
    let timer = null
    const tick = () => { timer = null; if (!pending.current) recovery.write(store.getState()) }
    const unsub = store.subscribe(() => {
      const present = store.getState().undoable.present
      if (present === last) return
      last = present
      if (!timer) timer = setTimeout(tick, recovery.AUTOSAVE_MS)
    })
    return () => { unsub(); if (timer) clearTimeout(timer) }
  }, [store])

  const restore = () => {
    const r = rec
    if (!r) return
    pending.current = false
    setRec(null)
    // like a scene update: lastSavedHash stays, so the state still counts as unsaved; reversible via undo
    store.dispatch(updateSceneFromXR(r.data))
    recovery.write(store.getState())
  }
  const discard = () => {
    const uid = rec && rec.boardUid
    pending.current = false
    setRec(null)
    recovery.remove(uid)
  }

  if (!rec || !host) return null
  return ReactDOM.createPortal(
    <div className="notification recovery-notice" role="status">
      <div className="notification__text">Unsaved changes from {timeText(rec.savedAt)} found</div>
      <button type="button" className="notification__action recovery-notice__restore" onClick={restore}>Restore</button>
      <button type="button" className="notification__action recovery-notice__discard" onClick={discard}>Discard</button>
    </div>,
    host
  )
}

export default RecoveryNotice
