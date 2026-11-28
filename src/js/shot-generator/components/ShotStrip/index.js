// Shot strip below the panel grid: all boards of the project as tiles (thumbnail, shot label, camera · mm).
// Click opens the board in the Shot Generator (shot-generator:loadBoardByUid), the last tile creates a new board
// from the active camera (requestInsertShot). Order/reordering is handled by the main window.
// Data: get-boards returns per board uid, shot, thumbnail, hasSg, number, duration, camera {name,fov}, shotMeta.
// If number/camera are missing (older main window), get-board is loaded per board (fallback).
import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react'
import { useSelector, useStore } from 'react-redux'
import path from 'path'
import fs from 'fs'
import { pathToFileURL } from 'url'
import { ipcRenderer } from 'electron'
const remote = require('@electron/remote')
// dialogs in the app look
const appDialog = require('../../../window/dialog')
const service = require('../../../windows/shot-generator/service')

import { getSceneObjects, getActiveCamera, getIsSceneDirty } from '../../../shared/reducers/shot-generator'
import { focalLengthMm } from '../../utils/shotChips'

// The IPC replies (once listeners without an ID) must not overlap -> all requests one after another
let queue = Promise.resolve()
const enqueue = fn => { const p = queue.then(fn, fn); queue = p.catch(() => {}); return p }
const withTimeout = (promise, ms) => Promise.race([promise, new Promise(resolve => setTimeout(() => resolve(null), ms))])

let cache = { path: null, boards: [] } // show something right away when the editor is rebuilt (board change)

const camLabel = (cams, index) => {
  const c = cams[index]
  if (!c) return null
  const name = c.name || `Camera ${index + 1}`
  return `${name.replace(/^Camera\b/, 'Cam')} · ${focalLengthMm(c.fov)} mm`
}
const camLabelFromData = data => {
  if (!data || !data.sceneObjects) return null
  const cams = Object.values(data.sceneObjects).filter(o => o.type === 'camera')
  return camLabel(cams, cams.findIndex(c => c.id === data.activeCamera))
}

const camLabelFromCamera = c => c ? `${(c.name || 'Camera').replace(/^Camera\b/, 'Cam')} · ${focalLengthMm(c.fov)} mm` : null

// find an existing image file for the board: board thumbnail, poster frame, Shot Generator thumbnail
const thumbUrl = (imagesDir, thumbnail) => {
  if (!thumbnail) return null
  const base = thumbnail.replace(/-thumbnail\.png$/, '')
  for (const name of [`${base}-thumbnail.png`, `${base}-posterframe.jpg`, `${base}-shot-generator-thumbnail.jpg`]) {
    try {
      const file = path.join(imagesDir, name)
      const st = fs.statSync(file)
      return pathToFileURL(file).href + '?v=' + Math.round(st.mtimeMs)
    } catch (e) { /* next variant */ }
  }
  return null
}

const ShotStrip = () => {
  const store = useStore()
  const board = useSelector(state => state.board)
  const filePath = useSelector(state => state.meta.storyboarderFilePath)
  const liveCam = useSelector(state => {
    const cams = Object.values(getSceneObjects(state)).filter(o => o.type === 'camera')
    return camLabel(cams, cams.findIndex(c => c.id === getActiveCamera(state)))
  })
  const [boards, setBoards] = useState(cache.path === filePath ? cache.boards : [])
  const scroller = useRef(null)
  const alive = useRef(true)
  useEffect(() => () => { alive.current = false }, [])

  const refresh = useCallback(async () => {
    if (!filePath) return
    const list = await enqueue(() => withTimeout(service.getBoards(), 5000))
    if (!list || !alive.current) return
    // Normal case: the list already contains everything (number, camera) -> one call
    if (list.every(b => 'camera' in b && 'number' in b)) {
      const done = list.map(b => ({ uid: b.uid, shot: b.shot, thumbnail: b.thumbnail, hasSg: b.hasSg, number: b.number, cam: camLabelFromCamera(b.camera) }))
      setBoards(done); cache = { path: filePath, boards: done }
      return
    }
    // Fallback: the list first, then load boards individually (label, camera)
    let next = list.map(b => ({ uid: b.uid, shot: b.shot, thumbnail: b.thumbnail, hasSg: b.hasSg, number: null, cam: null }))
    setBoards(next); cache = { path: filePath, boards: next }
    for (let i = 0; i < next.length; i++) {
      const full = await enqueue(() => withTimeout(service.getBoard(next[i].uid), 5000))
      if (!alive.current) return
      if (!full || full.uid !== next[i].uid) continue
      next = next.map((b, j) => j === i ? { ...b, shot: full.shot, number: full.number, cam: camLabelFromData(full.sg && full.sg.data) } : b)
      if (i === next.length - 1 || i % 4 === 3) { setBoards(next); cache = { path: filePath, boards: next } }
    }
    setBoards(next)
    cache = { path: filePath, boards: next }
  }, [filePath])

  // on start, after save/insert (setBoard with a new object) and on board change
  useEffect(() => { refresh() }, [refresh, board])

  const imagesDir = useMemo(() => filePath ? path.join(path.dirname(filePath), 'images') : '', [filePath])
  const tiles = useMemo(() => boards.map(b => ({ ...b, src: thumbUrl(imagesDir, b.thumbnail) })), [boards, imagesDir])

  useEffect(() => {
    const on = scroller.current && scroller.current.querySelector('.shot-strip__tile.on')
    if (on && on.scrollIntoView) on.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [boards.length, board.uid])

  const open = async (tile) => {
    if (tile.uid === board.uid) return
    if (getIsSceneDirty(store.getState())) {
      const { response: choice } = await appDialog.showMessageBox({
        type: 'question',
        buttons: ['Save and open', 'Discard changes', 'Cancel'],
        defaultId: 0,
        cancelId: 2,
        title: 'Unsaved changes',
        message: 'The scene of this board is not saved.',
        detail: 'Save it to the board before opening another one?'
      })
      if (choice === 2) return
      if (choice === 1) store.dispatch({ type: 'MARK_SAVED' }) // discarded: no recovery file either
      if (choice === 0) {
        await new Promise(resolve => {
          const timer = setTimeout(resolve, 10000)
          ipcRenderer.once('update', () => { clearTimeout(timer); resolve() })
          ipcRenderer.send('shot-generator:requestSaveShot')
        })
      }
    }
    service.loadBoardByUid(tile.uid)
  }
  const insertNew = () => ipcRenderer.send('shot-generator:requestInsertShot')

  const sceneName = filePath ? path.basename(filePath, path.extname(filePath)) : ''

  return (
    <div className="shot-strip">
      <div className="shot-strip__head">
        <span className="shot-strip__title">Scene · { sceneName }</span>
        <span className="shot-strip__hint">Click = open board</span>
      </div>
      <div className="shot-strip__tiles" ref={ scroller }>
        { tiles.map(t => {
          const on = t.uid === board.uid
          const label = t.shot || (t.number != null ? String(t.number) : '')
          return (
            <a href="#" key={ t.uid } data-uid={ t.uid } title={ 'Open board ' + label }
               className={ 'shot-strip__tile' + (on ? ' on' : '') }
               onClick={ e => { e.preventDefault(); open(t) } }>
              <div className="shot-strip__img" style={ t.src ? { backgroundImage: `url("${t.src}")` } : undefined }/>
              <div className="shot-strip__cap">
                <b>{ label }</b>
                <span>{ on ? liveCam : t.cam }</span>
              </div>
            </a>
          )
        }) }
        <a href="#" className="shot-strip__tile shot-strip__tile--new" onClick={ e => { e.preventDefault(); insertNew() } }
           title="Add the current scene as a new board after this one">
          <div className="shot-strip__img">
            <span>+ New board{ liveCam ? <React.Fragment><br/>from { liveCam.split(' · ')[0] }</React.Fragment> : null }</span>
          </div>
        </a>
      </div>
    </div>
  )
}

export default ShotStrip
