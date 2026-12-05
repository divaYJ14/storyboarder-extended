// Bottom bar of the Shot Generator = keyframe timeline of the shot (keyframe system, stages 1 + 2).
// Keys live on the scene objects (obj.keyframes, see shared/keyframes.js): cameras, characters
// (position, rotation, pose) and objects (position, rotation, scale). The shot length is the board
// duration of the main window (state.board.duration, synced both ways via IPC).
// Scrubbing and playback are a view, not an edit: the active camera gets its pose with meta.noHistory
// (UPDATE_OBJECT, unchanged from stage 1), characters and objects one batched APPLY_ANIM_POSES per frame
// (also noHistory). No auto-key: K / "Set key" sets a key; an edit while the playhead sits on a key
// updates that key (reducer). Board image = pose at the playhead.
// Groups (Cameras / Characters / Objects) move to their own tab once they have `threshold` tracks
// (same rules as the main window's track timeline: "never", moved back = not again, pop-up once).
// Own tabs: right-click a track → "New tab from selection" (selected tracks; Ctrl+click on the names
// adds to the selection). Saved with the scene in world.timelineTabs = [{ id, name, ids }]; a track's
// own color in sceneObject.trackColor (palette = the main window's track colors).
import React, { useState, useCallback, useEffect, useRef, useMemo } from 'react'
import { connect } from 'react-redux'
import classNames from 'classnames'
import { ipcRenderer } from 'electron'
import {
  selectObject,
  setActiveCamera,
  getActiveCamera,
  getSceneObjects,
  getSelections,
  getWorld,
  updateWorld,
  undoGroupStart,
  undoGroupEnd,
  updateObject,
  applyAnimPoses,
  setBoardDuration,
  setShotDurationBase
} from '../../../shared/reducers/shot-generator'
import {
  FPS, INTERPS, snap, sameTime, keyframesOf, shotLengthOf,
  removeKeyAt, moveKey, setInterp, timecode, channelKeyIndices,
  PROFILES, profileOf, upsertKeyFor, valueDiffers
} from '../../../shared/keyframes'
import { restOf } from '../../utils/animClock'
import { setShowPath, useShowPath, setPlayhead, setSeeker, setSceneTime, useMovePanel, setMovePanelOpen } from '../../utils/keyframeView'
import LineIcon from '../LineIcon'
import { tipProps } from '../Tip'

const INTERP_LABELS = { smooth: 'Smooth', linear: 'Linear', hold: 'Hold' }
const PAD = 14            // px left/right inside the track area
const MIN_SHOT = 6 / FPS  // shortest shot length when dragging the end
const GROUPS = ['camera', 'character', 'object']
const TAB_TYPES = ['character', 'object']   // groups that may move to their own tab
const DEFAULT_THRESHOLD = 4
const THRESHOLDS = [2, 3, 4, 6, 8, 12]
const MIN_BODY = 60, MAX_BODY = 600         // height handle (px of the track area)
// same palette as the main window's track timeline (LANE_COLORS in window/track-timeline.js)
const TRACK_COLORS = ['#574b3e', '#4b5a45', '#5a4552', '#3f5560', '#5f5a3c', '#4a4a62', '#604640', '#3e5a55']
const OWN = 'own:'                          // tab value of an own tab: OWN + id
const ownTabsOf = world => (world && Array.isArray(world.timelineTabs) ? world.timelineTabs : [])
const trackStyle = o => (o && o.trackColor ? { '--tr': o.trackColor } : undefined)

// pose without history: shown live (shot, free view, top view, inspector), not an undo step
const applyPose = (id, pose) => ({ type: 'UPDATE_OBJECT', payload: { id, ...pose }, meta: { noHistory: true } })

// small localStorage helpers (per-user view state, kept across sessions)
const readLS = (key, fallback) => { try { const v = JSON.parse(localStorage.getItem(key)); return v == null ? fallback : v } catch (e) { return fallback } }
const writeLS = (key, v) => { try { localStorage.setItem(key, JSON.stringify(v)) } catch (e) {} }
const OPEN_KEY = 'sg.kf.open'     // { [objectId | 'group:type']: true } = sub-tracks shown / group folded
const TABS_KEY = 'sg.kf.tabs'     // { tabs, movedBack, never, prompted, threshold: { type: n } }
const HEIGHT_KEY = 'sg.kf.height' // px of .kf-body
const ROW_KEY = 'sg.kf.rowHeight' // px per track row ("Track height" slider)
const TAGS = { camera: 'CAM', character: 'CHR', object: 'OBJ' }
const emptyTabs = () => ({ tabs: [], movedBack: [], never: [], prompted: [], threshold: {} })
const readTabs = () => ({ ...emptyTabs(), ...readLS(TABS_KEY, {}) })
const thresholdOf = (st, type) => st.threshold[type] || DEFAULT_THRESHOLD
const without = (list, v) => list.filter(x => x !== v)

const isTyping = el => !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)
const nameOf = (o, i) => o.name || o.displayName || (o.type === 'camera' ? `Camera ${i + 1}` : o.type)

// current values differ from the interpolated values at the playhead (only fields/bones the value has)
const differsFrom = (cur, val) => !!val && Object.keys(val).some(f => {
  if (f === 'skeleton' || f === 'handSkeleton') {
    const c = cur[f] || {}
    return Object.keys(val[f]).some(n => c[n] && valueDiffers(c[n].rotation, val[f][n].rotation, 1e-3))
  }
  return valueDiffers(cur[f], val[f], 1e-3)
})

// Ruler steps: major ticks with labels (1s, 2s ...), minor ticks in between
const rulerSteps = pxPerSec => {
  const major = [1, 2, 5, 10, 30, 60].find(s => s * pxPerSec >= 70) || 60
  const minor = major === 1 ? 0.5 : major / 2
  return { major, minor: minor * pxPerSec >= 28 ? minor : null }
}
const rulerLabel = t => {
  if (Math.abs(t - Math.round(t)) < 1e-6) return `${Math.round(t)}s`
  return `:${String(Math.round((t % 1) * FPS)).padStart(2, '0')}`
}

const THREE_ID = () => 'tab-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)

// name field of an own tab: Enter/blur = keep, Esc = cancel (keys stay in the field)
const TabNameField = ({ name, onDone }) => {
  const done = useRef(false)
  const finish = v => { if (done.current) return; done.current = true; onDone(v) }
  return (
    <input className="kf-tab kf-tab-name" defaultValue={name} autoFocus spellCheck={false}
      onFocus={e => e.currentTarget.select()}
      onKeyDown={e => {
        e.stopPropagation()
        if (e.key === 'Enter') finish(e.currentTarget.value)
        else if (e.key === 'Escape') finish(null)
      }}
      onBlur={e => finish(e.currentTarget.value)}/>
  )
}

const KeyframeTimeline = connect(
  state => ({
    board: state.board,
    activeCamera: getActiveCamera(state),
    sceneObjects: getSceneObjects(state),
    selections: getSelections(state),
    world: getWorld(state)
  }),
  {
    selectObject,
    setActiveCamera,
    undoGroupStart,
    undoGroupEnd,
    updateObject,
    updateWorld,
    setBoardDuration,
    setShotDurationBase,
    applyPose,
    applyAnimPoses
  }
)(
({ board, activeCamera, sceneObjects, selections, world, selectObject, setActiveCamera, undoGroupStart, undoGroupEnd, updateObject, updateWorld, setBoardDuration, setShotDurationBase, applyPose, applyAnimPoses }) => {

  const cameras = Object.values(sceneObjects).filter(o => o.type === 'camera')
  const cam = sceneObjects[activeCamera]
  // target of K / Set key: the one selected character or object, otherwise the shot camera
  const selObj = selections && selections.length === 1 ? sceneObjects[selections[0]] : null
  const target = selObj && selObj.type !== 'camera' && profileOf(selObj) ? selObj : cam
  const shotLen = shotLengthOf(board)
  const shotLabel = board.shot && board.shot.length ? board.shot : '—'
  const showPath = useShowPath()
  const movePanel = useMovePanel()

  const [t, setT] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [selected, setSelected] = useState(null)   // { id, index } of the selected key
  const [drag, setDrag] = useState(null)           // { id, index, t } while dragging a key
  const [endDrag, setEndDrag] = useState(null)     // shot length in s while dragging the end
  const [width, setWidth] = useState(600)
  const [barWidth, setBarWidth] = useState(1000) // whole bar: below 1020/760 px the head gets compact, then wraps
  const [frozenRange, setFrozenRange] = useState(null) // visible range stays fixed while dragging
  const [open, setOpenState] = useState(() => readLS(OPEN_KEY, {}))
  const [tabState, setTabState] = useState(readTabs)
  const [tab, setTab] = useState('main')           // 'main', a group type or OWN + id of an own tab
  const [renamingTab, setRenamingTab] = useState(null) // id of the own tab whose name field is open
  const [popup, setPopup] = useState(null)         // { type, n } first time a group moved out
  const [menu, setMenu] = useState(null)           // { type, x, y } context menu of a group / "+" / 'track' (+ id) / 'own' (+ tabId)
  const [flash, setFlash] = useState(null)         // short message in the header
  const [bodyH, setBodyH] = useState(() => readLS(HEIGHT_KEY, null))
  const [rowH, setRowH] = useState(() => readLS(ROW_KEY, 26))

  const toggleOpen = (id, e) => {
    if (e) e.stopPropagation()
    const next = { ...open, [id]: !open[id] }
    if (!next[id]) delete next[id]
    setOpenState(next)
    writeLS(OPEN_KEY, next)
  }
  const saveTabs = next => { setTabState(next); writeLS(TABS_KEY, next) }

  const areaRef = useRef()
  const barRef = useRef()
  const play = useRef({ raf: null, t0: 0, start: 0 })
  const ownKeyEdit = useRef(false)   // the next keyframes change of the target comes from this bar
  const flashTimer = useRef(null)
  const showFlash = msg => {
    setFlash(msg)
    clearTimeout(flashTimer.current)
    flashTimer.current = setTimeout(() => setFlash(null), 1800)
  }

  // tracks per group: cameras always; characters/objects with keys, plus the selected one (to key it)
  const tracks = useMemo(() => {
    const out = { camera: cameras, character: [], object: [] }
    Object.values(sceneObjects).forEach(o => {
      if (!o || o.type === 'camera' || !profileOf(o)) return
      if (keyframesOf(o).length || (target && o.id === target.id)) out[o.type].push(o)
    })
    return out
  }, [sceneObjects, target && target.id])

  // latest values for listeners / rAF
  const live = useRef({})
  live.current = { t, cam, target, shotLen, selected, playing, board, sceneObjects, selections, world }

  const allKeyTimes = GROUPS.reduce((acc, g) => acc.concat(...tracks[g].map(o => keyframesOf(o).map(k => k.t))), [])
  const shownLen = endDrag != null ? endDrag : shotLen
  const lastKeyT = allKeyTimes.length ? Math.max(...allKeyTimes) : 0
  const range = frozenRange ? frozenRange : (Math.max(shownLen, lastKeyT) + Math.max(0.5, 0.2 * Math.max(shownLen, lastKeyT)))
  const pxPerSec = Math.max(1, (width - 2 * PAD) / range)
  const xOf = time => PAD + time * pxPerSec
  live.current.range = range
  live.current.tab = tab
  live.current.pxPerSec = pxPerSec
  // max: upper limit (playhead and keys stay inside the shot; only the end handle may go past it)
  const timeOf = (clientX, max) => {
    const rect = areaRef.current.getBoundingClientRect()
    const { range, pxPerSec } = live.current
    const hi = max == null ? range : Math.min(range, max)
    return snap(Math.max(0, Math.min(hi, (clientX - rect.left - PAD) / pxPerSec)))
  }
  const clampT = time => Math.max(0, Math.min(live.current.shotLen, time))

  // track width
  useEffect(() => {
    const el = areaRef.current
    if (!el) return
    const measure = () => {
      setWidth(el.clientWidth || 600)
      if (barRef.current) setBarWidth(barRef.current.clientWidth || 1000)
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    if (barRef.current) ro.observe(barRef.current)
    return () => ro.disconnect()
  }, [])

  // ---- values at a time ----
  const goTo = useCallback((time) => {
    const { cam, sceneObjects } = live.current
    time = clampT(time)
    setT(time)
    const camKeys = keyframesOf(cam)
    if (cam && camKeys.length) applyPose(cam.id, PROFILES.camera.valueAt(camKeys, time))
    // characters and objects: one batched update per frame (cameras keep their own path)
    const values = {}
    let any = false
    Object.values(sceneObjects).forEach(o => {
      if (!o || o.type === 'camera' || !profileOf(o) || !keyframesOf(o).length) return
      const v = profileOf(o).valueAt(o.keyframes, time, { rest: restOf(o.id) })
      if (v) { values[o.id] = v; any = true }
    })
    if (any) applyAnimPoses(values)
  }, [])

  // ---- playback ----
  const stopLoop = () => {
    if (play.current.raf) cancelAnimationFrame(play.current.raf)
    play.current.raf = null
  }
  const pause = useCallback(() => { stopLoop(); setPlaying(false) }, [])
  const startPlay = useCallback(() => {
    const { t, shotLen } = live.current
    stopLoop()
    play.current.start = t >= shotLen - 1e-6 ? 0 : t
    play.current.t0 = performance.now()
    setPlaying(true)
    const step = now => {
      const { shotLen } = live.current
      const time = Math.min(shotLen, play.current.start + (now - play.current.t0) / 1000)
      goTo(time)
      if (time >= shotLen) { play.current.raf = null; setPlaying(false); return }
      play.current.raf = requestAnimationFrame(step)
    }
    play.current.raf = requestAnimationFrame(step)
  }, [])
  const togglePlay = useCallback(() => (live.current.playing ? pause() : startPlay()), [])
  const stop = useCallback(() => { pause(); goTo(0) }, [])
  const toEnd = useCallback(() => { pause(); goTo(live.current.shotLen) }, [])
  useEffect(() => () => { stopLoop(); clearTimeout(flashTimer.current) }, [])

  // new board / other camera: stop, playhead to the start (pose stays as saved)
  useEffect(() => { pause(); setT(0); setSelected(null) }, [board.uid, activeCamera])
  // keys changed (undo etc.): drop an invalid selection
  useEffect(() => {
    if (selected && !keyframesOf(sceneObjects[selected.id])[selected.index]) setSelected(null)
  })
  // playhead for the inspector diamond and for editing the key under it (not while playing)
  useEffect(() => { setPlayhead(playing ? null : t) }, [t, playing])
  useEffect(() => { setSceneTime(t) }, [t])
  useEffect(() => () => setSceneTime(null), [])
  useEffect(() => {
    setSeeker(time => { pause(); goTo(snap(time)) })
    return () => { setSeeker(null); setPlayhead(null) }
  }, [])
  // shorter shot: the playhead stays inside it
  useEffect(() => { if (t > shotLen + 1e-6) setT(shotLen) }, [shotLen])

  // an edit on the key under the playhead updated it (reducer): short confirmation
  const targetKeys = keyframesOf(target)
  const prevTarget = useRef({ id: null, keys: null })
  useEffect(() => {
    const prev = prevTarget.current
    prevTarget.current = { id: target && target.id, keys: target && target.keyframes }
    if (ownKeyEdit.current) { ownKeyEdit.current = false; return }
    if (!target || prev.id !== target.id || !prev.keys || prev.keys === target.keyframes || playing) return
    if (prev.keys.length !== targetKeys.length) return   // undo/redo of a set or delete
    const i = targetKeys.findIndex(k => sameTime(k.t, t))
    if (i < 0 || !prev.keys[i]) return
    const ch = profileOf(target).channels.find(c => c.keys.some(f => valueDiffers(prev.keys[i][f], targetKeys[i][f])))
    if (ch) showFlash(`Key updated · ${ch.label}`)
  }, [target && target.keyframes])

  // ---- keys ----
  const keysOf = id => keyframesOf(live.current.sceneObjects[id])
  const setKeyHere = useCallback(() => {
    const { t, target } = live.current
    if (!target) return
    const next = upsertKeyFor(profileOf(target), keyframesOf(target), t, target)
    ownKeyEdit.current = true
    updateObject(target.id, { keyframes: next })
    setSelected({ id: target.id, index: next.findIndex(k => sameTime(k.t, snap(t))) })
    showFlash(`Key set · ${nameOf(target, 0)}`)
  }, [])
  const deleteSelected = useCallback(() => {
    const { selected } = live.current
    if (!selected) return false
    const keys = keysOf(selected.id)
    if (!keys[selected.index]) return false
    const next = removeKeyAt(keys, selected.index)
    if (live.current.target && selected.id === live.current.target.id) ownKeyEdit.current = true
    updateObject(selected.id, { keyframes: next.length ? next : undefined })
    setSelected(null)
    return true
  }, [])
  // previous/next key of the K target (of all tracks if it has none)
  const jumpKey = useCallback(dir => {
    const { t, target, sceneObjects } = live.current
    let times = keyframesOf(target).map(k => k.t)
    if (!times.length) Object.values(sceneObjects).forEach(o => { if (profileOf(o)) times = times.concat(keyframesOf(o).map(k => k.t)) })
    times = times.filter(k => k <= live.current.shotLen + 1e-6).sort((a, b) => a - b)
    if (!times.length) return
    pause()
    const k = dir < 0 ? [...times].reverse().find(k => k < t - 1e-6) : times.find(k => k > t + 1e-6)
    if (k == null) return
    goTo(k)
    const i = keyframesOf(target).findIndex(key => sameTime(key.t, k))
    setSelected(i >= 0 ? { id: target.id, index: i } : null)
  }, [])
  const changeInterp = interp => {
    if (!selected) return
    updateObject(selected.id, { keyframes: setInterp(keyframesOf(sceneObjects[selected.id]), selected.index, interp) })
  }

  // ---- keyboard: Space play/pause, K set key, Delete key, Alt+Arrows key to key ----
  // capture phase, so KeyHandler (Delete = delete object) and CameraControls (arrows) don't react too
  useEffect(() => {
    const onKey = e => {
      if (isTyping(e.target) || e.ctrlKey || e.metaKey) return
      let handled = false
      if (e.code === 'Space' && !e.altKey) { if (!e.repeat) togglePlay(); handled = true }
      else if (e.code === 'KeyK' && !e.altKey && !e.shiftKey) { if (!e.repeat) setKeyHere(); handled = true }
      else if ((e.key === 'Delete' || e.key === 'Backspace') && live.current.selected) { handled = deleteSelected() }
      else if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { jumpKey(e.key === 'ArrowLeft' ? -1 : 1); handled = true }
      else if (e.key === 'Escape') { setMenu(null); setPopup(null) }
      if (handled) { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation() }
    }
    // a click outside the timeline deselects the key (then Delete deletes objects again)
    const onDown = e => {
      if (barRef.current && !barRef.current.contains(e.target)) { setSelected(null); setMenu(null) }
    }
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('mousedown', onDown, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('mousedown', onDown, true)
    }
  }, [])

  // ---- mouse: scrubbing ----
  const onAreaDown = e => {
    if (e.button !== 0) return
    e.preventDefault()
    setMenu(null)
    pause()
    goTo(timeOf(e.clientX, live.current.shotLen))
    const move = ev => goTo(timeOf(ev.clientX, live.current.shotLen))
    const up = () => { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up) }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
  }

  // ---- mouse: drag a key (any track) ----
  const onKeyDown = (id, index, e) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    pause()
    setSelected({ id, index })
    setFrozenRange(range)
    const x0 = e.clientX
    let moved = false, time = keysOf(id)[index].t
    const move = ev => {
      if (!moved && Math.abs(ev.clientX - x0) < 3) return
      moved = true
      time = timeOf(ev.clientX, live.current.shotLen)
      setDrag({ id, index, t: time })
    }
    const up = () => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
      setDrag(null)
      setFrozenRange(null)
      const keys = keysOf(id)
      if (!moved) { goTo(keys[index].t); return }
      if (sameTime(time, keys[index].t)) return
      const res = moveKey(keys, index, time)
      if (live.current.target && id === live.current.target.id) ownKeyEdit.current = true
      updateObject(id, { keyframes: res.keys })
      setSelected({ id, index: res.index })
      goTo(time)
    }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
  }

  // ---- mouse: drag the shot end (= board duration) ----
  const onEndDown = e => {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    pause()
    let len = live.current.shotLen
    setFrozenRange(range)
    const move = ev => { len = Math.max(MIN_SHOT, timeOf(ev.clientX)); setEndDrag(len) }
    const up = () => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
      setEndDrag(null)
      setFrozenRange(null)
      const { board, shotLen } = live.current
      if (sameTime(len, shotLen)) return
      const ms = Math.round(len * 1000)
      // own undo step: the old length goes into the current step, the new one is the next step
      setShotDurationBase(board.uid, Math.round(shotLen * 1000))
      setBoardDuration(board.uid, ms, true)
      ipcRenderer.send('shot-generator:set-duration', { uid: board.uid, duration: ms })
    }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
  }

  // ---- mouse: height handle on the top edge ----
  const onResizeDown = e => {
    if (e.button !== 0) return
    e.preventDefault()
    const body = barRef.current.querySelector('.kf-body')
    const h0 = body ? body.getBoundingClientRect().height : 120
    const y0 = e.clientY
    let h = h0
    const move = ev => { h = Math.round(Math.max(MIN_BODY, Math.min(MAX_BODY, h0 + y0 - ev.clientY))); setBodyH(h) }
    const up = () => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
      writeLS(HEIGHT_KEY, h)
    }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
  }

  // "Fit": the track area gets exactly as tall as its rows (within the limits of the height handle)
  const fitHeight = () => {
    const labels = barRef.current && barRef.current.querySelector('.kf-labels')
    if (!labels) return
    const h = Math.max(MIN_BODY, Math.min(MAX_BODY, labels.scrollHeight))
    setBodyH(h)
    writeLS(HEIGHT_KEY, h)
  }
  const changeRowH = e => { const v = Number(e.target.value); setRowH(v); writeLS(ROW_KEY, v) }

  const onCameraClick = useCallback((camId, e) => {
    e.preventDefault()
    undoGroupStart()
    selectObject(camId)
    setActiveCamera(camId)
    undoGroupEnd()
  }, [])
  const onObjectClick = (id, e) => { e.preventDefault(); selectObject(id) }
  // Ctrl/Shift+click on a track name: add to / remove from the selection (for "New tab from selection")
  const onLabelClick = (o, e) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey) {
      e.preventDefault()
      const sel = live.current.selections || []
      selectObject(sel.includes(o.id) ? sel.filter(id => id !== o.id) : [...sel, o.id])
      return
    }
    return o.type === 'camera' ? onCameraClick(o.id, e) : onObjectClick(o.id, e)
  }

  // ---- own tabs (saved with the scene) and track colors ----
  const saveOwnTabs = list => updateWorld({ timelineTabs: list })
  const newTabFromSelection = ids => {
    const list = ownTabsOf(live.current.world)
    let n = list.length + 1
    while (list.some(x => x.name === `Tab ${n}`)) n++
    const tabNew = { id: THREE_ID(), name: `Tab ${n}`, ids }
    saveOwnTabs([...list, tabNew])
    setMenu(null)
    setTab(OWN + tabNew.id)
    setRenamingTab(tabNew.id)
  }
  const renameOwnTab = (id, name) => {
    setRenamingTab(null)
    if (name == null) return
    name = name.trim()
    const list = ownTabsOf(live.current.world)
    const cur = list.find(x => x.id === id)
    if (!cur || !name || name === cur.name) return
    saveOwnTabs(list.map(x => (x.id === id ? { ...x, name } : x)))
  }
  const deleteOwnTab = id => {
    saveOwnTabs(ownTabsOf(live.current.world).filter(x => x.id !== id))
    setMenu(null)
    if (tab === OWN + id) setTab('main')
  }
  const removeFromOwnTab = (tabId, objId) => {
    saveOwnTabs(ownTabsOf(live.current.world).map(x => (x.id === tabId ? { ...x, ids: x.ids.filter(i => i !== objId) } : x)))
    setMenu(null)
  }
  const setTrackColor = (id, color) => {
    undoGroupStart()
    updateObject(id, { trackColor: color || null })
    undoGroupEnd()
    setMenu(null)
  }
  const onTrackMenu = (o, e) => {
    e.preventDefault()
    e.stopPropagation()
    const rect = barRef.current.getBoundingClientRect()
    setMenu({ type: 'track', id: o.id, x: e.clientX - rect.left, y: e.clientY - rect.top })
  }
  const onOwnTabMenu = (id, e) => {
    e.preventDefault()
    e.stopPropagation()
    const rect = barRef.current.getBoundingClientRect()
    setMenu({ type: 'own', tabId: id, x: e.clientX - rect.left, y: e.clientY - rect.top })
  }

  // ---- tabs: a group with `threshold` tracks moves to its own tab (once; "never" / moved back = stays) ----
  const counts = { camera: tracks.camera.length, character: tracks.character.length, object: tracks.object.length }
  useEffect(() => {
    let next = tabState, first = null
    TAB_TYPES.forEach(type => {
      const n = counts[type]
      if (n < thresholdOf(next, type) || next.tabs.includes(type) || next.never.includes(type) || next.movedBack.includes(type)) return
      next = { ...next, tabs: [...next.tabs, type] }
      if (!next.prompted.includes(type)) { next = { ...next, prompted: [...next.prompted, type] }; first = { type, n } }
    })
    if (next !== tabState) saveTabs(next)
    if (first) setPopup(first)
  }, [counts.character, counts.object, tabState.threshold])
  const ownTabs = ownTabsOf(world)
  const ownTab = tab.startsWith(OWN) ? ownTabs.find(x => OWN + x.id === tab) : null
  useEffect(() => {
    if (tab === 'main') return
    if (tab.startsWith(OWN) ? !ownTab : !tabState.tabs.includes(tab)) setTab('main')
  }, [tabState.tabs, ownTabs])

  const moveToTab = type => { saveTabs({ ...tabState, tabs: [...without(tabState.tabs, type), type], movedBack: without(tabState.movedBack, type) }); setMenu(null) }
  const moveBack = type => { saveTabs({ ...tabState, tabs: without(tabState.tabs, type), movedBack: [...without(tabState.movedBack, type), type] }); setMenu(null); setPopup(null); if (tab === type) setTab('main') }
  const toggleNever = type => {
    const never = tabState.never.includes(type)
    saveTabs({ ...tabState, never: never ? without(tabState.never, type) : [...tabState.never, type], tabs: never ? tabState.tabs : without(tabState.tabs, type) })
    if (!never && tab === type) setTab('main')
    setMenu(null)
  }
  // new threshold: the group is judged again (clears "never" and "moved back" for it)
  const setThreshold = (type, n) => {
    saveTabs({ ...tabState, threshold: { ...tabState.threshold, [type]: n }, never: without(tabState.never, type), movedBack: without(tabState.movedBack, type) })
    setMenu(null)
  }
  const onGroupMenu = (type, e) => {
    e.preventDefault()
    e.stopPropagation()
    const rect = barRef.current.getBoundingClientRect()
    setMenu({ type, x: e.clientX - rect.left, y: e.clientY - rect.top })
  }

  // dev/test hook (like window.__sgStore)
  useEffect(() => {
    window.__kf = {
      get t () { return live.current.t },
      get playing () { return live.current.playing },
      get selected () { return live.current.selected },
      target: () => live.current.target && live.current.target.id,
      keys: id => (id ? keysOf(id) : keyframesOf(live.current.target)),
      tabs: () => readTabs(),
      ownTabs: () => ownTabsOf(live.current.world),
      get tab () { return live.current.tab },
      shotLength: () => live.current.shotLen,
      setTime: time => { pause(); goTo(snap(time)) },
      setKey: setKeyHere,
      select: (id, index) => setSelected(id == null ? null : { id, index }),
      deleteSelected,
      play: startPlay,
      pause,
      stop,
      jumpKey
    }
  }, [])

  // ruler ticks
  const ticks = useMemo(() => {
    const { major, minor } = rulerSteps(pxPerSec)
    const out = []
    const step = minor || major
    for (let i = 0; i * step <= range + 1e-6; i++) {
      const time = i * step
      const isMajor = Math.abs(time / major - Math.round(time / major)) < 1e-6
      out.push({ time, isMajor })
    }
    return out
  }, [pxPerSec, range])

  // change hint: the K target differs from its keys at the playhead (and no key sits there)
  let hint = false
  if (target && targetKeys.length && !playing && !drag && !targetKeys.some(k => sameTime(k.t, t))) {
    const profile = profileOf(target)
    hint = differsFrom(profile.poseOf(target), profile.valueAt(targetKeys, t, { rest: restOf(target.id) }))
  }

  // rows (labels and tracks share them, so they line up)
  const rows = []
  // own tab: exactly its tracks (also without keys, so they can be keyed there)
  const ownList = type => ownTab.ids.map(id => sceneObjects[id]).filter(o => o && o.type === type && profileOf(o))
  GROUPS.forEach(type => {
    const list = ownTab ? ownList(type) : tracks[type]
    if (!list.length) return
    if (tab === 'main' && tabState.tabs.includes(type)) { rows.push({ kind: 'summary', type, n: list.length }); return }
    if (tab !== 'main' && !ownTab && tab !== type) return
    const folded = !!open['group:' + type]
    rows.push({ kind: 'group', type, n: list.length, folded })
    if (folded) return
    list.forEach((o, i) => {
      rows.push({ kind: 'obj', o, i: type === 'camera' ? cameras.indexOf(o) : i })
      if (open[o.id]) PROFILES[type].channels.forEach(ch => rows.push({ kind: 'sub', o, ch }))
    })
  })

  const shownKeysOf = o => keyframesOf(o).map((k, i) => (drag && drag.id === o.id && drag.index === i ? { ...k, t: drag.t } : k))
  const selKey = selected ? keyframesOf(sceneObjects[selected.id])[selected.index] : null
  const isSel = (o, i) => !!selected && selected.id === o.id && selected.index === i

  const diamond = (o, k, i, extra, title) => (
    <div key={i}
      className={classNames('kf-key', 'kf-key--' + (k.interp || 'smooth'), extra, {
        selected: isSel(o, i),
        at: !drag && sameTime(k.t, t),               // playhead on this key (lights up, like DaVinci)
        inshot: k.t <= shownLen + 1e-6               // inside the shot: above the dark area, end line and playhead
      })}
      style={{ left: xOf(k.t) }}
      title={title}
      onMouseDown={e => onKeyDown(o.id, i, e)}/>
  )

  const labelOf = (row, ri) => {
    if (row.kind === 'group' || row.kind === 'summary') {
      return (
        <div key={ri} className={classNames('kf-label', 'kf-label--group', 'kf-type-' + row.type)}
          title="Right-click: tab options" onContextMenu={e => onGroupMenu(row.type, e)}
          onClick={row.kind === 'group' ? e => toggleOpen('group:' + row.type, e) : undefined}>
          {row.kind === 'group' && <span className={classNames('kf-label-tri', { open: !row.folded })}>▸</span>}
          <i className="kf-swatch"/>
          <span className="kf-label-name">{PROFILES[row.type].label}</span>
          <span className="kf-label-count">{row.n}</span>
        </div>
      )
    }
    const { o } = row
    const isCam = o.type === 'camera'
    if (row.kind === 'sub') {
      return <div key={ri} className={classNames('kf-label', 'kf-label--sub', 'kf-type-' + o.type, { active: isCam ? o.id === activeCamera : o.id === (target && target.id) })} style={trackStyle(o)}>{row.ch.label}</div>
    }
    const active = isCam ? o.id === activeCamera : o.id === (target && target.id)
    const marked = selections && selections.length > 1 && selections.includes(o.id)
    return (
      <div key={ri} className={classNames('kf-label', 'kf-type-' + o.type, { active, marked })} style={trackStyle(o)}
        {...tipProps(isCam ? 'Camera track' : 'Track', (isCam ? 'Click makes this the shot camera.' : 'Click selects it, K then keys it.') + ' Ctrl+click marks several tracks. Right-click for track color and own tabs.', null, null, 'top')}
        onClick={e => onLabelClick(o, e)} onContextMenu={e => onTrackMenu(o, e)}>
        <span className={classNames('kf-label-tri', { open: open[o.id] })} title="Show the channels separately"
          onClick={e => toggleOpen(o.id, e)}>▸</span>
        <span className="kf-tag">{TAGS[o.type] || o.type.slice(0, 3).toUpperCase()}</span>
        <span className="kf-label-name">{nameOf(o, row.i)}</span>
        <span className="kf-label-count">{keyframesOf(o).length || ''}</span>
      </div>
    )
  }

  const trackOf = (row, ri) => {
    if (row.kind === 'summary') {
      return (
        <div key={ri} className={classNames('kf-track', 'kf-track--group', 'kf-track--summary', 'kf-type-' + row.type)}
          onMouseDown={e => e.stopPropagation()}>
          <span>{row.n} tracks in own tab</span>
          <button onClick={() => setTab(row.type)}>Open tab ↗</button>
        </div>
      )
    }
    if (row.kind === 'group') return <div key={ri} className={classNames('kf-track', 'kf-track--group', 'kf-type-' + row.type)}/>
    const { o } = row
    const list = shownKeysOf(o)
    const active = o.type === 'camera' ? o.id === activeCamera : o.id === (target && target.id)
    if (row.kind === 'sub') {
      return (
        <div key={ri} className={classNames('kf-track', 'kf-track--sub', 'kf-type-' + o.type, { active })} style={trackStyle(o)}>
          {channelKeyIndices(list, row.ch).map(i => diamond(o, list[i], i, 'kf-key--sub', `${row.ch.label} changes · ${timecode(list[i].t)}`))}
        </div>
      )
    }
    return (
      <div key={ri} className={classNames('kf-track', 'kf-type-' + o.type, { active })} style={trackStyle(o)}>
        {list.length >= 2 && (
          <div className="kf-span" style={{ left: xOf(list[0].t), width: xOf(list[list.length - 1].t) - xOf(list[0].t) }}/>
        )}
        {list.map((k, i) => diamond(o, k, i, null, `${timecode(k.t)} · ${INTERP_LABELS[k.interp || 'smooth']}`))}
        {hint && target && o.id === target.id && (
          <div className="kf-key kf-key--pending inshot" style={{ left: xOf(t) }} title="Changed here, no key yet · K sets key"/>
        )}
      </div>
    )
  }

  const menuType = menu && menu.type
  // right-click on a track name: own tabs and track color
  const trackMenu = id => {
    const o = sceneObjects[id]
    if (!o) return null
    const shown = new Set(rows.filter(r => r.kind === 'obj').map(r => r.o.id))
    const sel = (selections || []).filter(s => shown.has(s))
    const ids = sel.includes(id) ? sel : [id]
    return (
      <React.Fragment>
        <div className="kf-menu-item" onClick={() => newTabFromSelection(ids)}>{ids.length > 1 ? `New tab from selection (${ids.length})` : 'New tab from selection'}</div>
        {ownTab && <div className="kf-menu-item" onClick={() => removeFromOwnTab(ownTab.id, id)}>Remove from this tab</div>}
        <div className="kf-menu-sep"/>
        <div className="kf-menu-title">Track color</div>
        <div className="kf-menu-row kf-menu-swatches">
          {TRACK_COLORS.map(c => (
            <button key={c} className={classNames('kf-color', { on: o.trackColor === c })} style={{ background: c }} title={c}
              onClick={() => setTrackColor(id, c)}/>
          ))}
          <button className={classNames({ on: !o.trackColor })} onClick={() => setTrackColor(id, null)}>Default</button>
        </div>
      </React.Fragment>
    )
  }
  const tabbable = TAB_TYPES.filter(type => !tabState.tabs.includes(type))

  return (
    <div className={classNames('kf-bar', { 'kf-narrow': barWidth < 1240, 'kf-compact': barWidth < 1020, 'kf-tight': barWidth < 760 })} ref={barRef}
      style={{ '--kf-row': rowH + 'px' }}>
      <div className="kf-resize" {...tipProps('Timeline height', 'Drag to make the timeline taller or lower.', null, null, 'top')} onMouseDown={onResizeDown}/>
      {/* like the main window's timeline: time big on the left, transport in the middle, track height and Fit on the right */}
      <div className="kf-head">
        <div className="kf-head-l">
          <div className="kf-tc"><b>{timecode(drag ? drag.t : t)}</b><span> / {timecode(shownLen)}</span></div>
          {selKey && (
            <div className="kf-interp" {...tipProps('Into key', 'How the move runs into the selected key.', null, null, 'top')}>
              <span className="kf-interp-label">Into {timecode(selKey.t)}</span>
              {INTERPS.map(mode => (
                <button key={mode} className={classNames({ active: (selKey.interp || 'smooth') === mode })}
                  onClick={() => changeInterp(mode)}><span>{INTERP_LABELS[mode][0]}</span><span>{INTERP_LABELS[mode].slice(1)}</span></button>
              ))}
            </div>
          )}
          {flash
            ? <div className="kf-flash">{flash}</div>
            : hint
              ? <div className="kf-hint"><b>{nameOf(target, 0)}</b> changed · <kbd>K</kbd> sets key</div>
              : !selKey && <div className="kf-hints"><kbd>Space</kbd> play / pause</div>}
        </div>
        <div className="kf-transport">
          <button className="kf-opt" {...tipProps('To start', 'Playhead to the start of the shot.', null, 'first', 'top')} onClick={stop}><LineIcon name="first"/></button>
          <button {...tipProps('Previous key', 'Playhead to the previous key.', 'Alt+Left', 'prev', 'top')} onClick={() => jumpKey(-1)}><LineIcon name="prev"/></button>
          <button className={classNames('kf-play', { on: playing })} {...tipProps(playing ? 'Pause' : 'Play', 'Plays the shot in the shot view.', 'Space', 'play', 'top')} onClick={togglePlay}><LineIcon name={playing ? 'pause' : 'play'}/></button>
          <button {...tipProps('Next key', 'Playhead to the next key.', 'Alt+Right', 'next', 'top')} onClick={() => jumpKey(1)}><LineIcon name="next"/></button>
          <button className="kf-opt" {...tipProps('To end', 'Playhead to the end of the shot.', null, 'last', 'top')} onClick={toEnd}><LineIcon name="last"/></button>
        </div>
        <div className="kf-head-r">
          <button className="kf-setkey" {...tipProps('Set key', 'Sets a key at the playhead from ' + (target ? nameOf(target, 0) : 'the camera') + '. Overwrites a key there.', 'K', null, 'top')} onClick={setKeyHere}>
            <i>◆</i><span> Set key</span> <kbd>K</kbd>
          </button>
          <button className={classNames('kf-cammove', { on: movePanel.open })} {...tipProps('Camera move', 'Creates camera keys from a template: Push in, Arc, Dolly zoom …', null, 'camera', 'top')}
            onClick={() => { if (!movePanel.open) pause(); setMovePanelOpen(!movePanel.open) }}>
            <span>Camera move</span> <i>▾</i>
          </button>
          <button className={classNames('kf-toggle', { on: showPath })} {...tipProps('Paths', 'Shows the camera path in the free view.', null, null, 'top')}
            onClick={() => setShowPath(!showPath)}>Paths</button>
          <span className="kf-sep"/>
          <label className="kf-rowh" {...tipProps('Track height', 'Height of each track row.', null, null, 'top')}>
            <span>Track height</span>
            <input type="range" min={20} max={40} step={2} value={rowH} onChange={changeRowH}/>
          </label>
          <button className="kf-toggle kf-fit" {...tipProps('Fit', 'Makes the timeline exactly as tall as its tracks.', null, null, 'top')} onClick={fitHeight}>Fit</button>
        </div>
      </div>

      {(tabState.tabs.length > 0 || ownTabs.length > 0 || tracks.character.length + tracks.object.length > 0) && (
        <div className="kf-tabs">
          <button className={classNames('kf-tab', { on: tab === 'main' })} onClick={() => setTab('main')}>Timeline</button>
          {tabState.tabs.map(type => (
            <button key={type} className={classNames('kf-tab', 'kf-type-' + type, { on: tab === type })}
              onClick={() => setTab(type)} onContextMenu={e => onGroupMenu(type, e)}>
              <i className="kf-swatch"/>{PROFILES[type].label} <span>{counts[type]}</span>
            </button>
          ))}
          {ownTabs.map(x => (renamingTab === x.id
            ? <TabNameField key={x.id} name={x.name} onDone={v => renameOwnTab(x.id, v)}/>
            : <button key={x.id} className={classNames('kf-tab', 'kf-tab--own', { on: tab === OWN + x.id })}
              {...tipProps('Own tab', 'Shows only the tracks you put in it. Double-click renames it, right-click for more.', null, null, 'top')}
              onClick={() => setTab(OWN + x.id)} onDoubleClick={() => setRenamingTab(x.id)} onContextMenu={e => onOwnTabMenu(x.id, e)}>
              {x.name} <span>{x.ids.filter(id => sceneObjects[id]).length}</span>
            </button>
          ))}
          {tabbable.length > 0 && (
            <button className="kf-tab kf-tab--add" title="Move a group to its own tab"
              onClick={e => onGroupMenu('+', e)}>+</button>
          )}
        </div>
      )}

      <div className="kf-body" style={bodyH ? { maxHeight: bodyH, height: bodyH } : undefined}>
        <div className="kf-labels">
          <div className="kf-labels-ruler"><b>Shot {shotLabel}</b><span>{shownLen.toFixed(1)} s</span></div>
          {rows.map(labelOf)}
        </div>

        <div className="kf-area" ref={areaRef} onMouseDown={onAreaDown}>
          <div className="kf-out" style={{ left: xOf(shownLen) }}/>
          <div className="kf-ruler">
            {ticks.map(({ time, isMajor }) => (
              <div key={time} className={classNames('kf-tick', { major: isMajor })} style={{ left: xOf(time) }}>
                <span>{rulerLabel(time)}</span>
              </div>
            ))}
            {/* own grip for the shot end (= board duration); the playhead grip lives only here in the ruler */}
            <div className="kf-end" style={{ left: xOf(shownLen) }} onMouseDown={onEndDown}
              {...tipProps('Shot end', 'Drag to change the shot length, same as the board duration in the main window.', null, null, 'top')}/>
            <div className="kf-ph-grip" style={{ left: xOf(drag ? drag.t : t) }}/>
          </div>
          {rows.map(trackOf)}
          <div className="kf-playhead" style={{ left: xOf(drag ? drag.t : t) }}/>
          <div className="kf-endline" style={{ left: xOf(shownLen) }}/>
        </div>
      </div>

      {popup && (
        <div className={classNames('kf-popup', 'kf-type-' + popup.type)}>
          <div><i className="kf-swatch"/><b>{PROFILES[popup.type].label}</b> has {popup.n} tracks and moved to its own tab.</div>
          <div className="kf-popup-actions">
            <button className="primary" onClick={() => { setTab(popup.type); setPopup(null) }}>Open</button>
            <button onClick={() => moveBack(popup.type)}>Keep here</button>
            <button onClick={e => { const type = popup.type; setPopup(null); onGroupMenu(type, e) }}>Change threshold</button>
          </div>
        </div>
      )}

      {menu && (
        <div className="kf-menu" style={{ left: menu.x, bottom: Math.max(4, (barRef.current ? barRef.current.clientHeight : 200) - menu.y) }}
          onMouseDown={e => e.stopPropagation()}>
          {menuType === 'track' ? trackMenu(menu.id) : menuType === 'own' ? (
            <React.Fragment>
              <div className="kf-menu-item" onClick={() => { setMenu(null); setRenamingTab(menu.tabId) }}>Rename tab</div>
              <div className="kf-menu-item" onClick={() => deleteOwnTab(menu.tabId)}>Delete tab</div>
            </React.Fragment>
          ) : menuType === '+' ? tabbable.map(type => (
            <div key={type} className="kf-menu-item" onClick={() => moveToTab(type)}>Move {PROFILES[type].label} to own tab</div>
          )) : menuType === 'camera' ? (
            <div className="kf-menu-item disabled">Cameras stay in the timeline</div>
          ) : (
            <React.Fragment>
              {tabState.tabs.includes(menuType)
                ? <div className="kf-menu-item" onClick={() => moveBack(menuType)}>Move back to timeline</div>
                : <div className="kf-menu-item" onClick={() => moveToTab(menuType)}>Move to own tab</div>}
              <div className={classNames('kf-menu-item', { checked: tabState.never.includes(menuType) })}
                onClick={() => toggleNever(menuType)}>Never move to tab</div>
              <div className="kf-menu-sep"/>
              <div className="kf-menu-title">Own tab from … tracks</div>
              <div className="kf-menu-row">
                {THRESHOLDS.map(n => (
                  <button key={n} className={classNames({ on: thresholdOf(tabState, menuType) === n })}
                    onClick={() => setThreshold(menuType, n)}>{n}</button>
                ))}
              </div>
            </React.Fragment>
          )}
        </div>
      )}
    </div>
  )
})

export default KeyframeTimeline
