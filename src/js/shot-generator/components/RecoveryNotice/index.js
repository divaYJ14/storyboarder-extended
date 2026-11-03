// Wiederherstellung (S5): schreibt den ungespeicherten Stand gedrosselt weg und bietet ihn beim naechsten Oeffnen
// des Boards an: "Unsaved changes from <Zeit> found · Restore · Discard" (Look der Meldungen unten rechts).
// Logik der Datei: utils/recovery.js. Das Entfernen nach "Save to Board" macht die Store-Middleware in window.js.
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

  // Pruefen, ob fuer das geladene Board ein neuerer Stand vorliegt
  const check = useCallback(() => {
    const state = store.getState()
    const uid = state.board && state.board.uid
    const r = uid ? recovery.read(uid) : null
    if (!r) { pending.current = false; setRec(null); return }
    // identisch mit dem geladenen Stand: nichts zu holen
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

  // Autosave: nach einer Aenderung hoechstens alle 5 s schreiben. Solange eine Meldung offen ist,
  // bleibt die gefundene Datei unberuehrt (sonst ginge der aeltere Stand verloren).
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
    // wie ein Szenenupdate: lastSavedHash bleibt, der Stand gilt also weiter als ungespeichert; per Undo umkehrbar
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
