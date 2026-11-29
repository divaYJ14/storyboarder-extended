import React, { useEffect, useState, useRef, useCallback, useMemo } from 'react'
import { connect, useStore } from 'react-redux'
import * as THREE from 'three'
import {
    updateObject,
    setCameraShot,
    selectObject,
    setMainViewCamera,
    getSceneObjects,
    getActiveCamera,
} from '../../../shared/reducers/shot-generator'
import { ipcRenderer } from 'electron'
import CameraControls from '../../CameraControls'
import { ShotSizes } from '../../utils/cameraUtils'
import { TWO_SHOT_SIZES } from '../../utils/shotPose'
import { HINTS } from '../../utils/shotHints'
import { beginCameraMode } from '../../utils/cameraMode'
import { SIDES, SIDE_LABELS, MOVE_LABELS, poseOfCamera, keyState, moveOfKeys, moveKeysOf } from '../../utils/moveKeys'
import { keyframesOf, upsertKey, removeKeyAt, shotLengthOf, keyIndexAt, snap } from '../../../shared/camera-keyframes'
import { usePlayhead, seek } from '../../utils/keyframeView'
import { SIZE_CHIPS, ANGLE_CHIPS, FRAMING_CHIPS, focalLengthMm } from '../../utils/shotChips'

import KeyCommandsSingleton from '../KeyHandler/KeyCommandsSingleton'
import { useTranslation } from 'react-i18next'
import deepEqualSelector from '../../../utils/deepEqualSelector'
import HintChip from '../ShotHint'
import GuidesInspector from '../GuidesInspector'
import { MODES, setShotHintsMode, useShotHintsMode } from '../../utils/shotHints'
import LineIcon from '../LineIcon'

const LENS_CHIPS = [18, 24, 35, 50, 85, 135]
const MODE_LABELS = { text: 'Text only', picture: 'Text + picture', preview: 'Preview in panel' }

const characterListSelector = deepEqualSelector(
  [state => Object.values(getSceneObjects(state)).filter(o => o.type === 'character').map(o => ({ id: o.id, name: o.name || o.displayName }))],
  list => list
)

// Fold group like the main window inspector (layout B): caret, title, key diamond, current value on the right.
// Open state is kept per group (localStorage sg.fold.<storageKey>). Clicks on the diamond don't toggle the group.
const readFold = (key, fallback) => {
  if (!key) return fallback
  try { const v = localStorage.getItem('sg.fold.' + key); return v === null ? fallback : v === '1' } catch (e) { return fallback }
}
const FoldRow = ({ title, value, extra, children, defaultOpen = false, storageKey }) => {
  const [open, setOpenState] = useState(() => readFold(storageKey, defaultOpen))
  const setOpen = v => { setOpenState(v); if (storageKey) try { localStorage.setItem('sg.fold.' + storageKey, v ? '1' : '0') } catch (e) {} }
  return (
    <div className={'cam-fold' + (open ? ' cam-fold--open' : '')} data-fold={storageKey}>
      <div className="cam-fold__head" onClick={() => setOpen(!open)}>
        <i className="cam-fold__caret"/>
        <span className="cam-fold__title">{title}</span>
        {extra && <span className="cam-fold__extra" onClick={e => e.stopPropagation()} onContextMenu={e => e.stopPropagation()}>{extra}</span>}
        <span className="cam-fold__value">{value}</span>
      </div>
      {open && <div className="cam-fold__body">{children}</div>}
    </div>
  )
}
const chipLabel = (list, value) => { const c = list.find(([, v]) => v === value); return c ? c[0] : null }

const indexOfGreaterThan = (array, item) => {
  for (var i = 0, imax = array.length; i < imax; ++i) {
    if (array[i] > item) { return i }
  }
  return -1
}
const indexIn = (array, item) => {
  var i, j = indexOfGreaterThan(array, item)
  if (j === -1) { return array.length - 1 }
  if (j ===  0) { return j }
  i = j - 1
  return ((item - array[i]) < (array[j] - item)) ? i : j
}

// Reusable numeric input row component
const NumericRow = ({ label, value, onChange, color, unit, step = 0.01, precision = 2 }) => {
  const [editing, setEditing] = useState(false)
  const [editValue, setEditValue] = useState('')
  const inputRef = useRef(null)

  const displayValue = typeof value === 'number' ? value.toFixed(precision) : value

  const startEdit = () => {
    setEditValue(displayValue)
    setEditing(true)
    setTimeout(() => inputRef.current && inputRef.current.select(), 0)
  }

  const commitEdit = () => {
    setEditing(false)
    const parsed = parseFloat(editValue)
    if (!isNaN(parsed)) onChange(parsed)
  }

  const onKeyDown = (e) => {
    if (e.key === 'Enter') commitEdit()
    if (e.key === 'Escape') setEditing(false)
    if (e.key === 'ArrowUp') {
      e.preventDefault()
      const parsed = parseFloat(editValue)
      if (!isNaN(parsed)) {
        const newVal = parsed + step
        setEditValue(newVal.toFixed(precision))
        onChange(newVal)
      }
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      const parsed = parseFloat(editValue)
      if (!isNaN(parsed)) {
        const newVal = parsed - step
        setEditValue(newVal.toFixed(precision))
        onChange(newVal)
      }
    }
  }

  return (
    <div className="cam-prop-row">
      <div className="cam-prop-label" style={color ? { color } : undefined}>{label}</div>
      <div className="cam-prop-value">
        {editing ? (
          <input
            ref={inputRef}
            className="cam-prop-input"
            type="text"
            value={editValue}
            onChange={(e) => setEditValue(e.target.value)}
            onBlur={commitEdit}
            onKeyDown={onKeyDown}
          />
        ) : (
          <div className="cam-prop-display" onDoubleClick={startEdit}>
            {displayValue}{unit || ''}
          </div>
        )}
      </div>
    </div>
  )
}

// Keyframe diamond: empty = no key, filled = key matches the current pose, outline only = key differs.
// Click sets the key of the chosen side (whole pose), right-click/Alt-click deletes it.
const KeyDiamond = ({ side, state, onSet, onClear }) => {
  const label = SIDE_LABELS[side]
  const title = state === 'none' ? `Set ${label} key to the current pose`
    : state === 'here' ? `${label} key = current pose. Right-click to delete`
    : `${label} key differs from the current pose. Click to update, right-click to delete`
  return (
    <a href="#" className={'key-diamond key-diamond--' + state} title={title}
       onClick={e => { e.preventDefault(); e.altKey ? onClear() : onSet() }}
       onContextMenu={e => { e.preventDefault(); onClear() }}>
      <svg viewBox="0 0 12 12" width="12" height="12"><path d="M6 1 L11 6 L6 11 L1 6 Z"/></svg>
    </a>
  )
}

// Key diamond at the timeline playhead: filled = on a key (edits go into it), hollow = between keys,
// grey = no keys yet. Click = set a key at the playhead, right-click = delete the key there.
const PlayheadDiamond = ({ state, onSet, onClear }) => {
  const title = state === 'here' ? 'On a key: changes go into this key. Click = set again, right-click = delete key'
    : state === 'off' ? 'Between keys: click = set a key at the playhead'
    : 'Set a key at the playhead'
  return (
    <a href="#" className={'key-diamond key-diamond--' + state} title={title}
       onClick={e => { e.preventDefault(); e.altKey ? onClear() : onSet() }}
       onContextMenu={e => { e.preventDefault(); onClear() }}>
      <svg viewBox="0 0 12 12" width="12" height="12"><path d="M6 1 L11 6 L6 11 L1 6 Z"/></svg>
    </a>
  )
}

// Lens preset chip
const LensChip = ({ mm, active, onClick }) => (
  <div
    className={`sg-chip ${active ? 'sg-chip--active' : ''}`}
    onClick={() => onClick(mm)}
  >
    {mm}
  </div>
)


const CameraPanelInspector = connect(
    state => ({
      activeCamera: getSceneObjects(state)[getActiveCamera(state)],
      cameraShots: state.cameraShots,
      mainViewCamera: state.mainViewCamera,
      characters: characterListSelector(state),
      shotNumber: state.board && state.board.shot,
      shotLength: shotLengthOf(state.board),
      guides: state.workspace.guides,
    }),
    {
      updateObject,
      setCameraShot,
      selectObject,
      setMainViewCamera
    }
)(
  React.memo(({
      activeCamera,
      cameraShots,
      updateObject,
      setCameraShot,
      setMainViewCamera,
      selectObject,
      mainViewCamera,
      characters,
      shotNumber,
      shotLength,
      guides,
    }) => {
    if (!activeCamera) return <div className="camera-inspector-v2"/>

    const { t } = useTranslation()
    const fakeCamera = useRef()
    const hintsMode = useShotHintsMode()
    const store = useStore()
    const [keySide, setKeySide] = useState('start')
    const playhead = usePlayhead()

    // Keyboard shortcuts (keep existing behavior)
    useEffect(() => {
      KeyCommandsSingleton.getInstance().addKeyCommand({ key: "t", value: () => setMainViewCamera(mainViewCamera === 'ortho' ? 'live' : 'ortho') })
      return () => KeyCommandsSingleton.getInstance().removeKeyCommand({ key: "t", value: () => setMainViewCamera(mainViewCamera === 'ortho' ? 'live' : 'ortho') })
    }, [mainViewCamera])

    useEffect(() => {
      KeyCommandsSingleton.getInstance().addKeyCommand({ key: "Escape", value: () => selectObject(activeCamera) })
      return () => KeyCommandsSingleton.getInstance().removeKeyCommand({ key: "Escape", value: () => selectObject(activeCamera) })
    }, [activeCamera])

    // Roll keyboard shortcut
    const rollCamera = useCallback((event) => {
      let roll = {
        'z': Math.max(activeCamera.roll - THREE.Math.DEG2RAD, -45 * THREE.Math.DEG2RAD),
        'x': Math.min(activeCamera.roll + THREE.Math.DEG2RAD, 45 * THREE.Math.DEG2RAD)
      }[event.key]
      updateObject(activeCamera.id, { roll })
      beginCameraMode()
    }, [activeCamera])

    useEffect(() => {
      KeyCommandsSingleton.getInstance().addKeyCommand({
        key: "cameraRoll",
        keyCustomCheck: (event) => (event.key === 'z' || event.key === 'x') &&
                            !event.shiftKey && !event.metaKey && !event.ctrlKey && !event.altKey && !event.mousePressed,
        value: (event) => { rollCamera(event) }
      })
      return () => KeyCommandsSingleton.getInstance().removeKeyCommand({ key: "cameraRoll" })
    }, [activeCamera, rollCamera])

    // Focal length logic
    const mms = [14, 18, 21, 24, 28, 35, 50, 85, 100, 135, 200]
    const fovs = useMemo(() => {
      fakeCamera.current = fakeCamera.current || new THREE.PerspectiveCamera(activeCamera.fov, 2.348927875243665)
      return mms.map(mm => {
        fakeCamera.current.setFocalLength(mm)
        return fakeCamera.current.fov
      }).sort((a, b) => a - b)
    }, [])

    const switchCameraFocalLength = useCallback((iterator) => {
      let index = indexIn(fovs, activeCamera.fov)
      let switchTo = index + iterator
      let fov = fovs[Math.max(Math.min(switchTo, fovs.length - 1), 0)]
      fakeCamera.current.fov = fov
      updateObject(activeCamera.id, { fov })
      beginCameraMode()
    }, [activeCamera])

    const focalLength = useMemo(() => {
      if (!fakeCamera.current) return 0
      fakeCamera.current.fov = activeCamera.fov
      return Math.round(fakeCamera.current.getFocalLength())
    }, [activeCamera.fov])

    const setFocalLengthMm = useCallback((mm) => {
      fakeCamera.current = fakeCamera.current || new THREE.PerspectiveCamera(activeCamera.fov, 2.348927875243665)
      fakeCamera.current.setFocalLength(mm)
      updateObject(activeCamera.id, { fov: fakeCamera.current.fov })
    }, [activeCamera])

    // Lens keyboard shortcuts
    useEffect(() => {
      KeyCommandsSingleton.getInstance().addKeyCommand({ key: "[", value: () => switchCameraFocalLength(1) })
      return () => KeyCommandsSingleton.getInstance().removeKeyCommand({ key: "[" })
    }, [switchCameraFocalLength])
    useEffect(() => {
      KeyCommandsSingleton.getInstance().addKeyCommand({ key: "]", value: () => switchCameraFocalLength(-1) })
      return () => KeyCommandsSingleton.getInstance().removeKeyCommand({ key: "]" })
    }, [switchCameraFocalLength])

    // WASD movement keyboard shortcuts remain via KeyHandler component

    // Derived values
    const panDeg = Math.round(THREE.Math.radToDeg(activeCamera.rotation))
    const tiltDeg = Math.round(THREE.Math.radToDeg(activeCamera.tilt))
    const rollDeg = Math.round(THREE.Math.radToDeg(activeCamera.roll))

    // Keyframes: Start = first key, End = last key of camera.keyframes (the timeline below the view
    // edits all keys); diamond per group, move detection
    const keyframes = keyframesOf(activeCamera)
    const moveKeys = moveKeysOf(activeCamera)
    const diamondState = keyState(moveKeys, keySide, activeCamera)
    const sideTime = side => side === 'start'
      ? (keyframes.length ? keyframes[0].t : 0)
      : (keyframes.length >= 2 ? keyframes[keyframes.length - 1].t : shotLength)
    const setKey = () => updateObject(activeCamera.id, { keyframes: upsertKey(keyframes, sideTime(keySide), poseOfCamera(activeCamera)) })
    const clearKey = () => {
      const index = keySide === 'start' ? 0 : keyframes.length >= 2 ? keyframes.length - 1 : -1
      if (index < 0 || !keyframes.length) return
      const next = removeKeyAt(keyframes, index)
      updateObject(activeCamera.id, { keyframes: next.length ? next : undefined })
    }
    const clearKeys = () => updateObject(activeCamera.id, { keyframes: undefined })
    const pickSide = side => {
      setKeySide(side)
      // jump to the pose: through the timeline playhead (otherwise the pose would be written into the key under it)
      if (moveKeys && moveKeys[side]) {
        if (playhead != null) seek(sideTime(side))
        else updateObject(activeCamera.id, poseOfCamera(moveKeys[side]))
      }
    }
    const suggestedMove = moveOfKeys(moveKeys)
    const diamond = <KeyDiamond side={keySide} state={diamondState} onSet={setKey} onClear={clearKey}/>
    // with the timeline open: diamonds work at the playhead (one key holds all values)
    const atIndex = keyIndexAt(keyframes, playhead)
    const phState = !keyframes.length ? 'none' : atIndex >= 0 ? 'here' : 'off'
    const setKeyAtPlayhead = () => updateObject(activeCamera.id, { keyframes: upsertKey(keyframes, snap(playhead), poseOfCamera(activeCamera)) })
    const clearKeyAtPlayhead = () => {
      if (atIndex < 0) return
      const next = removeKeyAt(keyframes, atIndex)
      updateObject(activeCamera.id, { keyframes: next.length ? next : undefined })
    }
    const keyDiamond = playhead == null ? diamond
      : <PlayheadDiamond state={phState} onSet={setKeyAtPlayhead} onClear={clearKeyAtPlayhead}/>

    // Shot chips: setCameraShot -> SceneManagerR3fLarge applies setShot. stamp = timestamp, so clicking again recomputes.
    const shot = cameraShots[activeCamera.id] || {}
    const applyShot = (values) => setCameraShot(activeCamera.id, {
      size: shot.size,
      angle: shot.angle,
      character: shot.character,
      framing: shot.framing,
      ...values,
      stamp: Date.now()
    })
    const characterValid = shot.character && characters.some(c => c.id === shot.character)
    const framing = shot.framing || 'single'
    const noCharacters = characters.length === 0
    const needsTwo = characters.length < 2
    const TWO_REASON = 'Needs two characters in the scene.'
    const camName = activeCamera.name || activeCamera.displayName || 'Camera'
    const guideNames = [guides.center && 'Center', guides.thirds && 'Thirds', guides.eyeline && 'Eyeline'].filter(Boolean)

    // Hover preview: what would happen if this chip were clicked now (without dispatch). text(r) -> "Preview: Camera 2 on Jonah"
    const previewFor = (values, label) => () => ({
      shot: { size: shot.size, angle: shot.angle, character: shot.character, framing: shot.framing, ...values, cameraId: activeCamera.id },
      selections: store.getState().undoable.present.selections,
      fov: activeCamera.fov,
      aspect: store.getState().aspectRatio,
      label,
      text: r => {
        const c = r && r.subject && characters.find(x => x.id === r.subject.userData.id)
        return `Preview: ${camName}${c ? ' on ' + c.name : ''}`
      }
    })
    // Two shot only knows sizes up to MCU (two faces in CU don't make a picture): a tighter size becomes MCU on switching
    const sizeForFraming = (f, size) => (f === 'two' && size && !TWO_SHOT_SIZES.includes(size)) ? ShotSizes.MEDIUM_CLOSE_UP : (size || ShotSizes.MEDIUM)
    const isPov = framing === 'pov'
    const POV_REASON = "POV has no size or angle: the camera is the person's eyes."

    return (
      <div className="camera-inspector-v2">
        {/* Header (layout B): type icon, name, shot and lens */}
        <div className="cam-head">
          <span className="cam-head__avatar"><LineIcon name="camera"/></span>
          <span className="cam-head__text">
            <span className="cam-head__name">{camName}</span>
            <span className="cam-head__sub">{shotNumber != null ? `Shot ${shotNumber} · ` : ''}{focalLength} mm</span>
          </span>
          <span className="cam-head__spacer"/>
          <span className="cam-head__live">LIVE</span>
        </div>

        {/* Shot: size, angle, framing with picture hints */}
        <FoldRow title="Shot" storageKey="cam.shot" defaultOpen
          value={[chipLabel(SIZE_CHIPS, shot.size), chipLabel(ANGLE_CHIPS, shot.angle), chipLabel(FRAMING_CHIPS, framing)].filter(Boolean).join(' · ') || '—'}>
          <div className="cam-chip-row">
            <span className="cam-chip-label">Size</span>
            <span className="cam-chips">
              {SIZE_CHIPS.map(([label, value]) => (
                <HintChip key={label} hintId={label} active={shot.size === value}
                  disabled={noCharacters || isPov || (framing === 'two' && !TWO_SHOT_SIZES.includes(value))}
                  disabledReason={isPov ? POV_REASON : 'Too tight for two people. Use MCU or wider.'}
                  getPreview={previewFor({ size: value }, label)}
                  onClick={() => applyShot({ size: value })}/>
              ))}
            </span>
          </div>
          <div className="cam-chip-row">
            <span className="cam-chip-label">Angle</span>
            <span className="cam-chips">
              {ANGLE_CHIPS.map(([label, value]) => (
                <HintChip key={label} hintId={label} active={shot.angle === value} disabled={noCharacters || isPov}
                  disabledReason={POV_REASON}
                  getPreview={previewFor({ angle: value }, label)}
                  onClick={() => applyShot({ angle: value })}/>
              ))}
            </span>
          </div>
          <div className="cam-chip-row">
            <span className="cam-chip-label">Framing</span>
            <span className="cam-chips">
              {FRAMING_CHIPS.map(([label, value]) => (
                <HintChip key={label} hintId={label} active={framing === value}
                  disabled={noCharacters || (value !== 'single' && needsTwo)}
                  disabledReason={TWO_REASON}
                  getPreview={previewFor({ framing: value, size: sizeForFraming(value, shot.size) }, label)}
                  onClick={() => applyShot({ framing: value, size: sizeForFraming(value, shot.size) })}/>
              ))}
            </span>
          </div>
          <div className="cam-chip-row">
            <span className="cam-chip-label">On</span>
            <select
              className="cam-select"
              value={characterValid ? shot.character : ''}
              disabled={noCharacters}
              onChange={(e) => applyShot({ character: e.target.value || undefined })}
            >
              <option value="">Nearest character</option>
              {characters.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div className="cam-hint">
            {noCharacters ? 'Add a character to use shot sizes.' : 'Camera moves, characters stay where they are.'}
            <span
              className="cam-hints-switch"
              title="Shot hints: how the tooltips on the chips look (Text only / Text + picture / Preview in panel)"
              onClick={() => setShotHintsMode(MODES[(MODES.indexOf(hintsMode) + 1) % MODES.length])}
            >Hints: {MODE_LABELS[hintsMode]}</span>
          </div>
        </FoldRow>

        {/* Lens */}
        <FoldRow title="Lens" storageKey="cam.lens" defaultOpen value={`${focalLength} mm`} extra={playhead != null && keyDiamond}>
          <div className="cam-lens-row">
            {LENS_CHIPS.map(mm => (
              <LensChip
                key={mm}
                mm={mm}
                active={focalLength === mm}
                onClick={setFocalLengthMm}
              />
            ))}
          </div>
        </FoldRow>

        {/* Position */}
        <FoldRow title="Position" storageKey="cam.position" defaultOpen extra={keyDiamond}
          value={`${(activeCamera.x || 0).toFixed(1)} · ${(activeCamera.y || 0).toFixed(1)} · ${(activeCamera.z || 0).toFixed(1)} m`}>
          <NumericRow
            label="X" color="var(--x)" unit=" m"
            value={activeCamera.x} step={0.1} precision={2}
            onChange={(v) => updateObject(activeCamera.id, { x: v })}
          />
          <NumericRow
            label="Y" color="var(--y)" unit=" m"
            value={activeCamera.y} step={0.1} precision={2}
            onChange={(v) => updateObject(activeCamera.id, { y: v })}
          />
          <NumericRow
            label="Z" color="var(--z)" unit=" m"
            value={activeCamera.z} step={0.1} precision={2}
            onChange={(v) => updateObject(activeCamera.id, { z: v })}
          />
        </FoldRow>

        {/* Rotation */}
        <FoldRow title="Rotation" storageKey="cam.rotation" defaultOpen extra={keyDiamond}
          value={`${Math.round(panDeg)}° · ${Math.round(tiltDeg)}° · ${Math.round(rollDeg)}°`}>
          <NumericRow
            label="Pan" unit="°"
            value={panDeg} step={1} precision={0}
            onChange={(v) => updateObject(activeCamera.id, { rotation: THREE.Math.degToRad(v) })}
          />
          <NumericRow
            label="Tilt" unit="°"
            value={tiltDeg} step={1} precision={0}
            onChange={(v) => updateObject(activeCamera.id, { tilt: THREE.Math.degToRad(v) })}
          />
          <NumericRow
            label="Roll" unit="°"
            value={rollDeg} step={1} precision={0}
            onChange={(v) => {
              const clamped = Math.max(-45, Math.min(45, v))
              updateObject(activeCamera.id, { roll: THREE.Math.degToRad(clamped) })
            }}
          />
        </FoldRow>

        {/* Collapsed */}
        <FoldRow title="Camera move" storageKey="cam.move" value={suggestedMove ? MOVE_LABELS[suggestedMove] : '—'} defaultOpen>
          <div className="cam-chip-row">
            <span className="cam-chip-label">Key</span>
            <span className="cam-chips cam-keyside">
              {SIDES.map(side => (
                <div key={side} className={'sg-chip' + (keySide === side ? ' sg-chip--active' : '') + (moveKeys && moveKeys[side] ? ' has-key' : '')}
                  title={moveKeys && moveKeys[side] ? `Go to the ${SIDE_LABELS[side]} pose` : `Edit the ${SIDE_LABELS[side]} key with the diamonds`}
                  onClick={() => pickSide(side)}>{SIDE_LABELS[side]}</div>
              ))}
            </span>
          </div>
          <div className="cam-hint cam-move-result">
            {suggestedMove
              ? <span><b>{MOVE_LABELS[suggestedMove]}</b> · suggested{suggestedMove === 'static' ? ' (both keys are the same pose)' : ''}</span>
              : 'Set Start and End with the diamond next to Position or Rotation to describe a move.'}
            {moveKeys && <a href="#" className="cam-move-clear" onClick={e => { e.preventDefault(); clearKeys() }}>Clear keys</a>}
          </div>
        </FoldRow>
        <FoldRow title="Guides" storageKey="cam.guides" value={guideNames.length ? guideNames.join(', ') : 'Off'}>
          <GuidesInspector/>
        </FoldRow>
      </div>
    )
  }
))

export default CameraPanelInspector
