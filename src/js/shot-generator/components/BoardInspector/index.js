// Bottom bar of the Shot Generator = keyframe timeline of the shot camera (stage 1 of the keyframe system).
// Keys live on the camera (camera.keyframes, see shared/camera-keyframes.js), the shot length is the
// board duration of the main window (state.board.duration, synced both ways via IPC).
// Scrubbing and playback set the camera pose with meta.noHistory: shown everywhere, but no undo step.
// Board image = pose at the playhead.
import React, { useState, useCallback, useEffect, useRef, useMemo } from 'react'
import { connect } from 'react-redux'
import classNames from 'classnames'
import { ipcRenderer } from 'electron'
import {
  selectObject,
  setActiveCamera,
  getActiveCamera,
  getSceneObjects,
  undoGroupStart,
  undoGroupEnd,
  updateObject,
  setBoardDuration,
  setShotDurationBase
} from '../../../shared/reducers/shot-generator'
import {
  FPS, INTERPS, snap, sameTime, poseOf, keyframesOf, shotLengthOf,
  upsertKey, removeKeyAt, moveKey, setInterp, poseAt, timecode,
  CHANNELS, channelKeyIndices
} from '../../../shared/camera-keyframes'
import { setShowPath, useShowPath, setPlayhead, setSeeker, setSceneTime } from '../../utils/keyframeView'

const INTERP_LABELS = { smooth: 'Smooth', linear: 'Linear', hold: 'Hold' }
const PAD = 14            // px left/right inside the track area
const MIN_SHOT = 6 / FPS  // shortest shot length when dragging the end

// pose without history: shown live (shot, free view, top view, inspector), not an undo step
const applyPose = (id, pose) => ({ type: 'UPDATE_OBJECT', payload: { id, ...pose }, meta: { noHistory: true } })

// which camera tracks are expanded (per camera id, kept across sessions)
const OPEN_KEY = 'sg.kf.open'
const readOpen = () => { try { return JSON.parse(localStorage.getItem(OPEN_KEY)) || {} } catch (e) { return {} } }
const writeOpen = v => { try { localStorage.setItem(OPEN_KEY, JSON.stringify(v)) } catch (e) {} }

const isTyping = el => !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)

// Ruler steps: major ticks with labels (1s, 2s ...), minor ticks in between
const rulerSteps = pxPerSec => {
  const major = [1, 2, 5, 10, 30, 60].find(s => s * pxPerSec >= 70) || 60
  const minor = major === 1 ? 0.5 : major / 2
  return { major, minor: minor * pxPerSec >= 28 ? minor : null }
}
const rulerLabel = (t, major) => {
  if (Math.abs(t - Math.round(t)) < 1e-6) return `${Math.round(t)}s`
  return `:${String(Math.round((t % 1) * FPS)).padStart(2, '0')}`
}

const KeyframeTimeline = connect(
  state => ({
    board: state.board,
    activeCamera: getActiveCamera(state),
    sceneObjects: getSceneObjects(state)
  }),
  {
    selectObject,
    setActiveCamera,
    undoGroupStart,
    undoGroupEnd,
    updateObject,
    setBoardDuration,
    setShotDurationBase,
    applyPose
  }
)(
({ board, activeCamera, sceneObjects, selectObject, setActiveCamera, undoGroupStart, undoGroupEnd, updateObject, setBoardDuration, setShotDurationBase, applyPose }) => {

  const cameras = Object.values(sceneObjects).filter(o => o.type === 'camera')
  const cam = sceneObjects[activeCamera]
  const keys = keyframesOf(cam)
  const shotLen = shotLengthOf(board)
  const shotLabel = board.shot && board.shot.length ? board.shot : '—'
  const showPath = useShowPath()

  const [t, setT] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [selected, setSelected] = useState(null)   // index of the selected key (active camera)
  const [drag, setDrag] = useState(null)           // { index, t } while dragging a key
  const [endDrag, setEndDrag] = useState(null)     // shot length in s while dragging the end
  const [width, setWidth] = useState(600)
  const [barWidth, setBarWidth] = useState(1000) // whole bar: below 1020/760 px the head gets compact, then wraps (no overflow under the inspector)
  const [frozenRange, setFrozenRange] = useState(null) // visible range stays fixed while dragging
  const [open, setOpenState] = useState(readOpen)       // { [cameraId]: true } = sub-tracks shown
  const toggleOpen = (id, e) => {
    e.stopPropagation()
    const next = { ...open, [id]: !open[id] }
    if (!next[id]) delete next[id]
    setOpenState(next)
    writeOpen(next)
  }

  const areaRef = useRef()
  const barRef = useRef()
  const play = useRef({ raf: null, t0: 0, start: 0 })

  // latest values for listeners / rAF
  const live = useRef({})
  live.current = { t, keys, cam, shotLen, selected, playing, board }

  const shownLen = endDrag != null ? endDrag : shotLen
  const lastKeyT = keys.length ? keys[keys.length - 1].t : 0
  // while dragging the range stays put (the shot end stops at the right edge; after the drop the range
  // grows with a margin, so a longer shot takes another drag instead of running away)
  const range = frozenRange ? frozenRange :(Math.max(shownLen, lastKeyT) + Math.max(0.5, 0.2 * Math.max(shownLen, lastKeyT)))
  const pxPerSec = Math.max(1, (width - 2 * PAD) / range)
  const xOf = time => PAD + time * pxPerSec
  // drag handlers live across renders: read the current scale from the ref, not from the closure
  live.current.range = range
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

  // ---- pose at a time ----
  const goTo = useCallback((time) => {
    const { keys, cam } = live.current
    time = clampT(time)
    setT(time)
    if (cam && keys.length) applyPose(cam.id, poseAt(keys, time))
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
  useEffect(() => () => stopLoop(), [])

  // new board / other camera: stop, playhead to the start (pose stays as saved)
  useEffect(() => { pause(); setT(0); setSelected(null) }, [board.uid, activeCamera])
  // keys changed (undo etc.): drop an invalid selection
  useEffect(() => { if (selected != null && selected >= keys.length) setSelected(null) }, [keys.length])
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

  // ---- keys ----
  const setKeyHere = useCallback(() => {
    const { t, keys, cam } = live.current
    if (!cam) return
    const next = upsertKey(keys, t, poseOf(cam))
    updateObject(cam.id, { keyframes: next })
    setSelected(next.findIndex(k => sameTime(k.t, snap(t))))
  }, [])
  const deleteSelected = useCallback(() => {
    const { keys, cam, selected } = live.current
    if (!cam || selected == null || !keys[selected]) return false
    const next = removeKeyAt(keys, selected)
    updateObject(cam.id, { keyframes: next.length ? next : undefined })
    setSelected(null)
    return true
  }, [])
  const jumpKey = useCallback(dir => {
    const { t, keys } = live.current
    if (!keys.length) return
    pause()
    const list = dir < 0 ? [...keys].reverse() : keys
    const k = list.find(k => k.t <= live.current.shotLen + 1e-6 && (dir < 0 ? k.t < t - 1e-6 : k.t > t + 1e-6))
    if (!k) return
    goTo(k.t)
    setSelected(keys.indexOf(k))
  }, [])
  const changeInterp = interp => {
    if (!cam || selected == null) return
    updateObject(cam.id, { keyframes: setInterp(keys, selected, interp) })
  }

  // ---- keyboard: Space play/pause, K set key, Delete key, Alt+Arrows key to key ----
  // capture phase, so KeyHandler (Delete = delete object) and CameraControls (arrows) don't react too
  useEffect(() => {
    const onKey = e => {
      if (isTyping(e.target) || e.ctrlKey || e.metaKey) return
      let handled = false
      if (e.code === 'Space' && !e.altKey) { if (!e.repeat) togglePlay(); handled = true }
      else if (e.code === 'KeyK' && !e.altKey && !e.shiftKey) { if (!e.repeat) setKeyHere(); handled = true }
      else if ((e.key === 'Delete' || e.key === 'Backspace') && live.current.selected != null) { handled = deleteSelected() }
      else if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { jumpKey(e.key === 'ArrowLeft' ? -1 : 1); handled = true }
      if (handled) { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation() }
    }
    // a click outside the timeline deselects the key (then Delete deletes objects again)
    const onDown = e => { if (barRef.current && !barRef.current.contains(e.target)) setSelected(null) }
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
    pause()
    goTo(timeOf(e.clientX, live.current.shotLen))
    const move = ev => goTo(timeOf(ev.clientX, live.current.shotLen))
    const up = () => { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up) }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
  }

  // ---- mouse: drag a key ----
  const onKeyDown = (index, e) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    pause()
    setSelected(index)
    setFrozenRange(range)
    const x0 = e.clientX
    let moved = false, time = keys[index].t
    const move = ev => {
      if (!moved && Math.abs(ev.clientX - x0) < 3) return
      moved = true
      time = timeOf(ev.clientX, live.current.shotLen)
      setDrag({ index, t: time })
    }
    const up = () => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
      setDrag(null)
      setFrozenRange(null)
      const { keys, cam } = live.current
      if (!moved) { goTo(keys[index].t); return }
      if (sameTime(time, keys[index].t)) return
      const res = moveKey(keys, index, time)
      updateObject(cam.id, { keyframes: res.keys })
      setSelected(res.index)
      setT(clampT(time))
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

  const onCameraClick = useCallback((camId, e) => {
    e.preventDefault()
    undoGroupStart()
    selectObject(camId)
    setActiveCamera(camId)
    undoGroupEnd()
  }, [])

  // dev/test hook (like window.__sgStore)
  useEffect(() => {
    window.__kf = {
      get t () { return live.current.t },
      get playing () { return live.current.playing },
      get selected () { return live.current.selected },
      keys: () => live.current.keys,
      shotLength: () => live.current.shotLen,
      setTime: time => { pause(); goTo(snap(time)) },
      setKey: setKeyHere,
      select: i => setSelected(i),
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

  // keys of the active camera, with the dragged one at its preview time
  const shownKeys = keys.map((k, i) => (drag && drag.index === i ? { ...k, t: drag.t } : k))
  const selKey = selected != null ? keys[selected] : null

  return (
    <div className={classNames('kf-bar', { 'kf-compact': barWidth < 1020, 'kf-tight': barWidth < 760 })} ref={barRef}>
      <div className="kf-head">
        <div className="kf-title"><em>Keyframes <span>·</span> </em>Shot {shotLabel}</div>
        <div className="kf-transport">
          <button className="kf-opt" title="To start" onClick={stop}>|◀</button>
          <button title="Previous key (Alt+Left)" onClick={() => jumpKey(-1)}>◀◆</button>
          <button className={classNames('kf-play', { on: playing })} title="Play / Pause (Space)" onClick={togglePlay}>{playing ? '❚❚' : '▶'}</button>
          <button className="kf-opt" title="Stop (back to start)" onClick={stop}>■</button>
          <button title="Next key (Alt+Right)" onClick={() => jumpKey(1)}>◆▶</button>
        </div>
        <div className="kf-tc"><b>{timecode(drag ? drag.t : t)}</b><span> / {timecode(shownLen)}</span></div>
        <button className="kf-setkey" title="Set a key at the playhead from the current camera (overwrites a key there)" onClick={setKeyHere}>
          <i>◆</i><span> Set key</span> <kbd>K</kbd>
        </button>
        {selKey && (
          <div className="kf-interp" title="How the move runs into the selected key">
            <span className="kf-interp-label">Into key {timecode(selKey.t)}</span>
            {INTERPS.map(mode => (
              <button key={mode} className={classNames({ active: (selKey.interp || 'smooth') === mode })}
                title={INTERP_LABELS[mode]} onClick={() => changeInterp(mode)}><span>{INTERP_LABELS[mode][0]}</span><span>{INTERP_LABELS[mode].slice(1)}</span></button>
            ))}
          </div>
        )}
        <div className="kf-spacer"/>
        <button className={classNames('kf-toggle', { on: showPath })} title="Show the camera path in the free view"
          onClick={() => setShowPath(!showPath)}>Path</button>
        <div className="kf-hints"><b>Space</b> play · <b>Alt+Arrows</b> key to key · <b>Del</b> key · <b>{FPS}</b> fps</div>
      </div>

      <div className="kf-body">
        <div className="kf-labels">
          <div className="kf-labels-ruler"/>
          <div className="kf-label kf-label--clip">Shot</div>
          {cameras.map((c, i) => (
            <React.Fragment key={c.id}>
              <div className={classNames('kf-label', { active: c.id === activeCamera })}
                title="Make this the shot camera" onClick={e => onCameraClick(c.id, e)}>
                <span className={classNames('kf-label-tri', { open: open[c.id] })} title="Show position, rotation and focal length separately"
                  onClick={e => toggleOpen(c.id, e)}>▸</span>
                <span className="kf-label-num">{i + 1}</span>
                <span className="kf-label-name">{c.name || c.displayName || `Camera ${i + 1}`}</span>
                <span className="kf-label-count">{keyframesOf(c).length || ''}</span>
              </div>
              {open[c.id] && CHANNELS.map(ch => (
                <div key={ch.id} className={classNames('kf-label', 'kf-label--sub', { active: c.id === activeCamera })}>{ch.label}</div>
              ))}
            </React.Fragment>
          ))}
        </div>

        <div className="kf-area" ref={areaRef} onMouseDown={onAreaDown}>
          <div className="kf-out" style={{ left: xOf(shownLen) }}/>
          <div className="kf-ruler">
            {ticks.map(({ time, isMajor }) => (
              <div key={time} className={classNames('kf-tick', { major: isMajor })} style={{ left: xOf(time) }}>
                <span>{rulerLabel(time)}</span>
              </div>
            ))}
            <div className="kf-end" style={{ left: xOf(shownLen) }} onMouseDown={onEndDown}
              title="Drag = shot length (same as the board duration in the main window)">
              ↔ {shownLen.toFixed(1)} s
            </div>
          </div>
          <div className="kf-track kf-track--clip">
            <div className="kf-clip" style={{ left: xOf(0), width: xOf(shownLen) - xOf(0) }}
              title="Shot length (same as the board duration in the main window). Drag the right edge to change it.">
              <span className="kf-clip-label"><b>Shot {shotLabel}</b> {shownLen.toFixed(1)} s</span>
              <div className="kf-clip-handle" onMouseDown={onEndDown}/>
            </div>
          </div>
          {cameras.map(c => {
            const active = c.id === activeCamera
            const list = active ? shownKeys : keyframesOf(c)
            const subs = open[c.id] ? CHANNELS.map(ch => ({ ch, idx: channelKeyIndices(list, ch) })) : []
            return (
              <React.Fragment key={c.id}>
              <div className={classNames('kf-track', { active })}>
                {list.length >= 2 && (
                  <div className="kf-span" style={{ left: xOf(list[0].t), width: xOf(list[list.length - 1].t) - xOf(list[0].t) }}/>
                )}
                {list.map((k, i) => (
                  <div key={i}
                    className={classNames('kf-key', 'kf-key--' + (k.interp || 'smooth'), {
                      selected: active && i === selected,
                      at: active && !drag && sameTime(k.t, t),         // playhead on this key (lights up, like DaVinci)
                      inshot: k.t <= shownLen + 1e-6                     // inside the shot: above the dark area, end line and playhead
                    })}
                    style={{ left: xOf(k.t) }}
                    title={`${timecode(k.t)} · ${INTERP_LABELS[k.interp || 'smooth']}`}
                    onMouseDown={active ? e => onKeyDown(i, e) : undefined}/>
                ))}
              </div>
              {subs.map(({ ch, idx }) => (
                <div key={ch.id} className={classNames('kf-track', 'kf-track--sub', { active })}>
                  {idx.map(i => (
                    <div key={i}
                      className={classNames('kf-key', 'kf-key--sub', 'kf-key--' + (list[i].interp || 'smooth'), {
                        selected: active && i === selected,
                        at: active && !drag && sameTime(list[i].t, t),
                        inshot: list[i].t <= shownLen + 1e-6
                      })}
                      style={{ left: xOf(list[i].t) }}
                      title={`${ch.label} changes · ${timecode(list[i].t)}`}
                      onMouseDown={active ? e => onKeyDown(i, e) : undefined}/>
                  ))}
                </div>
              ))}
              </React.Fragment>
            )
          })}
          <div className="kf-playhead" style={{ left: xOf(drag ? drag.t : t) }}>
            <span>{timecode(drag ? drag.t : t).slice(3)}</span>
          </div>
          <div className="kf-endline" style={{ left: xOf(shownLen) }}/>
        </div>
      </div>
    </div>
  )
})

export default KeyframeTimeline
